import { randomUUID } from 'node:crypto';
import {
  AiProviderError,
  type ChatMessage,
  type ChatProvider,
  type TokenUsage,
} from '@atlas365/ai-providers';
import { detectInjectionSignals, redactSecrets } from '@atlas365/security';
import type {
  AnswerFlag,
  Citation,
  Classification,
  ComplianceAnalysisMode,
  Language,
  ResearchActivity,
  SourceCheck,
  VerificationSummary,
} from '@atlas365/shared-types';
import type { DocumentationSource, Evidence } from '@atlas365/source-connectors';
import { classifyQuestion, type DomainDefinition } from './classification.js';
import { extractUrls, stripCitationMarkers, validateAnswer } from './citation-validation.js';
import {
  hasRelevantEvidence,
  pickArticlesToFetch,
  rankEvidence,
  sectionsFromArticle,
} from './evidence-selection.js';
import type { KnowledgeSource } from './knowledge-sources.js';
import {
  buildSystemPrompt,
  buildUserTurn,
  renderAttachmentBlocks,
  renderEvidenceBlocks,
} from './prompts.js';

export interface ResearchProfile {
  key: string;
  instructions: string;
  complianceAnalysis: ComplianceAnalysisMode;
  maxEvidenceItems: number;
  fetchFullArticles: number;
  temperature: number | null;
  language: Language;
}

export interface ResearchModel {
  deploymentName: string;
  supportsStructuredOutput: boolean;
  maxOutputTokens: number | null;
}

export interface ResearchRequest {
  question: string;
  /** Earlier turns of the conversation, oldest first. */
  history: ChatMessage[];
  attachments: { fileName: string; content: string }[];
  profile: ResearchProfile;
  model: ResearchModel;
  provider: ChatProvider;
  domains: readonly DomainDefinition[];
  /** Null when the Microsoft Learn server is disabled, missing or has no usable tools. */
  learn: DocumentationSource | null;
  learnUnavailableReason: string | null;
  /** Compliance framework sources (BIO2, NIST, CIS) in display order. */
  complianceSources: readonly KnowledgeSource[];
  /** Organisation-specific policy sources. */
  organisationSources: readonly KnowledgeSource[];
  /** Internal knowledge base (uploaded documents, approved websites); consulted for technical questions. */
  internalSources?: readonly KnowledgeSource[];
  redactSecrets: boolean;
  signal: AbortSignal;
}

export interface ResearchEvents {
  activity(activity: ResearchActivity): void;
  classification(classification: Classification): void;
  evidence(citations: Citation[]): void;
  delta(text: string): void;
}

export interface ResearchOutcome {
  status: 'completed' | 'cancelled';
  content: string;
  citations: Citation[];
  evidence: Evidence[];
  verification: VerificationSummary;
  classification: Classification;
  activities: ResearchActivity[];
  usage: TokenUsage;
}

/** Thrown when research fails; carries the state gathered so far for persistence. */
export class ResearchError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly partial: {
      content: string;
      activities: ResearchActivity[];
      classification: Classification | null;
      citations: Citation[];
      evidence: Evidence[];
      usage: TokenUsage;
    },
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ResearchError';
  }
}

/** Domains whose links may be repeated from retrieved content (official Microsoft properties). */
export const TRUSTED_LINK_DOMAINS = [
  'microsoft.com',
  'azure.com',
  'office.com',
  'microsoft365.com',
  'cloud.microsoft',
  'windows.com',
  'powerplatform.com',
];

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isTrustedLinkHost(host: string | null, sourceHosts: ReadonlySet<string>): boolean {
  if (!host) return false;
  return (
    sourceHosts.has(host) || TRUSTED_LINK_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))
  );
}

const HISTORY_TURNS = 8;
const OTHER_SOURCE_SLOTS = 3;

interface SourceCheckInput {
  source: KnowledgeSource;
  available: boolean;
  detail: string;
  found: number;
}
const HISTORY_CHARS = 4000;
const MAX_SECTIONS_PER_ARTICLE = 4;

class ActivityTracker {
  readonly list: ResearchActivity[] = [];
  constructor(private readonly emit: (a: ResearchActivity) => void) {}

  start(
    kind: ResearchActivity['kind'],
    label: string,
    extra?: { toolName?: string | null; serverName?: string | null },
  ): string {
    const activity: ResearchActivity = {
      id: randomUUID(),
      kind,
      label,
      status: 'running',
      detail: null,
      toolName: extra?.toolName ?? null,
      serverName: extra?.serverName ?? null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    this.list.push(activity);
    this.emit({ ...activity });
    return activity.id;
  }

  finish(
    id: string,
    status: Exclude<ResearchActivity['status'], 'running'>,
    detail: string | null = null,
  ): void {
    const a = this.list.find((x) => x.id === id);
    if (!a) return;
    a.status = status;
    a.detail = detail;
    a.finishedAt = new Date().toISOString();
    this.emit({ ...a });
  }

  /** Records an activity that completed instantly. */
  record(
    kind: ResearchActivity['kind'],
    label: string,
    status: Exclude<ResearchActivity['status'], 'running'>,
    detail: string | null,
  ): void {
    this.finish(this.start(kind, label), status, detail);
  }

  cancelRunning(): void {
    for (const a of this.list) if (a.status === 'running') this.finish(a.id, 'failed', 'Cancelled');
  }
}

function addUsage(total: TokenUsage, u: TokenUsage | null | undefined): void {
  if (!u) return;
  total.inputTokens += u.inputTokens;
  total.outputTokens += u.outputTokens;
}

function toCitation(e: Evidence, index: number, cited: boolean): Citation {
  return {
    index,
    sourceKind: e.sourceKind,
    evidenceKind: e.evidenceKind,
    title: e.title,
    publisher: e.publisher,
    url: e.url,
    section: e.section,
    pageNumber: e.pageNumber,
    controlId: e.controlId,
    frameworkVersion: e.frameworkVersion,
    publishedAt: e.publishedAt?.toISOString() ?? null,
    modifiedAt: e.modifiedAt?.toISOString() ?? null,
    retrievedAt: e.retrievedAt.toISOString(),
    excerpt: e.content.length > 1200 ? `${e.content.slice(0, 1200)}…` : e.content,
    toolName: e.toolName,
    serverName: e.serverName,
    flags: e.flags,
    cited,
  };
}

function isAbort(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof AiProviderError && error.code === 'aborted');
}

/**
 * Controlled research pipeline:
 * classification → source planning → Microsoft Learn retrieval → compliance source checks →
 * evidence ranking → grounded generation → citation and claim validation.
 *
 * Every activity event corresponds to work that is actually performed, and every source status is
 * derived from retrieval results by this code — never asserted by the model.
 */
export class ResearchOrchestrator {
  async run(req: ResearchRequest, events: ResearchEvents): Promise<ResearchOutcome> {
    const acts = new ActivityTracker((a) => events.activity(a));
    const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
    const flags = new Set<AnswerFlag>();
    const notices: string[] = [];
    let classification: Classification | null = null;
    let selected: Evidence[] = [];
    let content = '';

    const fail = (message: string, code: string, cause?: unknown): never => {
      acts.cancelRunning();
      throw new ResearchError(
        message,
        code,
        {
          content,
          activities: acts.list,
          classification,
          citations: selected.map((e, i) => toCitation(e, i + 1, false)),
          evidence: selected,
          usage,
        },
        { cause },
      );
    };

    try {
      // 1. Safety: redact credentials before anything leaves the platform.
      let question = req.question;
      let attachments = req.attachments;
      let history = req.history.slice(-HISTORY_TURNS).map((m) => ({
        role: m.role,
        content: (m.role === 'assistant' ? stripCitationMarkers(m.content) : m.content).slice(
          0,
          HISTORY_CHARS,
        ),
      }));
      if (req.redactSecrets) {
        let redacted = 0;
        const q = redactSecrets(question);
        question = q.text;
        redacted += q.redactedCount;
        attachments = attachments.map((a) => {
          const r = redactSecrets(a.content);
          redacted += r.redactedCount;
          return { ...a, content: r.text };
        });
        history = history.map((m) => {
          const r = redactSecrets(m.content);
          return { ...m, content: r.text };
        });
        if (redacted > 0) {
          flags.add('secrets_redacted');
          notices.push(
            `${redacted} potential secret(s) were redacted before content was sent to the AI provider.`,
          );
          acts.record(
            'safety',
            'Redacting credentials before sending content to the AI provider',
            'completed',
            `${redacted} value(s) redacted`,
          );
        }
      }
      const injectionHits = attachments.flatMap((a) =>
        detectInjectionSignals(a.content).map(() => a.fileName),
      );
      if (injectionHits.length > 0) {
        notices.push(
          `Attached file(s) ${[...new Set(injectionHits)].join(', ')} contain instruction-like text. It was treated as data only.`,
        );
        acts.record(
          'safety',
          'Checking attachments for embedded instructions',
          'completed',
          'Instruction-like text found and isolated',
        );
      }

      // 2. Classification
      const classifyId = acts.start(
        'classification',
        'Classifying the question and identifying Microsoft products',
      );
      const classified = await classifyQuestion({
        provider: req.provider,
        model: req.model.deploymentName,
        strictSchema: req.model.supportsStructuredOutput,
        question,
        history,
        domains: req.domains,
        signal: req.signal,
      });
      classification = classified.classification;
      addUsage(usage, classified.usage);
      const domainNames = classification.domains
        .map((k) => req.domains.find((d) => d.key === k)?.name ?? k)
        .join(', ');
      acts.finish(
        classifyId,
        'completed',
        [
          `Intent: ${classification.intent}`,
          domainNames ? `Products: ${domainNames}` : null,
          classified.fallbackReason
            ? `Keyword classification used (model classification failed: ${classified.fallbackReason.slice(0, 120)})`
            : null,
        ]
          .filter(Boolean)
          .join(' · '),
      );
      events.classification(classification);

      const language =
        req.profile.language === 'auto' ? classification.language : req.profile.language;
      const learnRequired =
        classification.microsoftRelated ||
        (classification.intent !== 'general' && classification.intent !== 'not-microsoft');
      const complianceRequired =
        req.profile.complianceAnalysis === 'always' ||
        (req.profile.complianceAnalysis === 'auto' && classification.complianceRelevant);

      // 3. Microsoft Learn retrieval
      const learnEvidence: Evidence[] = [];
      let learnAttempts = 0;
      let learnFailures = 0;
      const learnErrors: string[] = [];
      const queries =
        classification.searchQueries.length > 0
          ? classification.searchQueries
          : [question.slice(0, 300)];

      if (learnRequired && req.learn) {
        const learn = req.learn;
        const searches = queries.map(async (query) => {
          const id = acts.start('retrieval', `Searching Microsoft Learn: “${query}”`, {
            toolName: learn.capabilities().search,
            serverName: learn.serverName,
          });
          learnAttempts++;
          const res = await learn.search(query, req.signal);
          if (res.ok) {
            learnEvidence.push(...res.evidence);
            acts.finish(id, 'completed', `${res.evidence.length} result(s)`);
          } else {
            learnFailures++;
            learnErrors.push(res.error);
            acts.finish(id, 'failed', res.error.slice(0, 300));
          }
        });
        if (classification.needsCodeSamples && learn.capabilities()['code-search']) {
          searches.push(
            (async () => {
              const query = queries[0]!;
              const id = acts.start('retrieval', 'Searching official Microsoft code samples', {
                toolName: learn.capabilities()['code-search'],
                serverName: learn.serverName,
              });
              const res = await learn.searchCode(query, undefined, req.signal);
              if (res.ok) {
                // Code samples are supplementary: keep the best few.
                learnEvidence.push(...res.evidence.slice(0, 3));
                acts.finish(id, 'completed', `${res.evidence.length} sample(s)`);
              } else {
                acts.finish(id, 'failed', res.error.slice(0, 300));
              }
            })(),
          );
        }
        await Promise.all(searches);
        if (req.signal.aborted) throw new DOMException('Aborted', 'AbortError');

        if (
          learn.capabilities().fetch &&
          req.profile.fetchFullArticles > 0 &&
          learnEvidence.length > 0
        ) {
          const articles = pickArticlesToFetch(learnEvidence, req.profile.fetchFullArticles);
          await Promise.all(
            articles.map(async (article) => {
              const id = acts.start(
                'retrieval',
                `Retrieving official documentation: ${article.title}`,
                {
                  toolName: learn.capabilities().fetch,
                  serverName: learn.serverName,
                },
              );
              const res = await learn.fetchArticle(article.url, req.signal);
              if (!res.ok) {
                acts.finish(id, 'failed', res.error.slice(0, 300));
                return;
              }
              const sections = sectionsFromArticle({
                markdown: res.markdown,
                url: article.url,
                fallbackTitle: article.title,
                queryText: [question, ...queries].join(' '),
                retrievedAt: res.retrievedAt,
                toolName: res.toolName,
                serverName: learn.serverName,
                toolExecutionId: res.toolExecutionId,
                maxSections: MAX_SECTIONS_PER_ARTICLE,
                maxSectionChars: 3500,
              });
              learnEvidence.push(...sections);
              acts.finish(id, 'completed', `${sections.length} relevant section(s) extracted`);
            }),
          );
        }
      } else if (learnRequired) {
        acts.record(
          'retrieval',
          'Searching Microsoft Learn',
          'failed',
          req.learnUnavailableReason ?? 'Microsoft Learn is not configured',
        );
      }
      if (req.signal.aborted) throw new DOMException('Aborted', 'AbortError');

      // 4. Compliance and organisation sources
      const otherEvidence: Evidence[] = [];
      const otherChecks: SourceCheckInput[] = [];
      const otherSources = [...req.complianceSources, ...req.organisationSources];
      if (complianceRequired) {
        for (const source of otherSources) {
          const id = acts.start('compliance', `Checking ${source.label}`);
          const avail = await source.availability();
          if (!avail.available) {
            otherChecks.push({ source, available: false, detail: avail.detail, found: 0 });
            acts.finish(id, 'skipped', avail.detail);
            continue;
          }
          const found = await source.search([question, ...queries].join(' '), req.signal);
          otherEvidence.push(...found);
          otherChecks.push({ source, available: true, detail: avail.detail, found: found.length });
          acts.finish(id, 'completed', `${found.length} relevant item(s)`);
        }
      }

      // Internal knowledge is optional enrichment: consulted for technical questions when content exists.
      const internalChecks: SourceCheckInput[] = [];
      if (learnRequired) {
        for (const source of req.internalSources ?? []) {
          const avail = await source.availability();
          if (!avail.available) {
            internalChecks.push({ source, available: false, detail: avail.detail, found: 0 });
            continue;
          }
          const id = acts.start('retrieval', `Searching ${source.label}`);
          const found = await source.search([question, ...queries].join(' '), req.signal);
          otherEvidence.push(...found);
          internalChecks.push({
            source,
            available: true,
            detail: avail.detail,
            found: found.length,
          });
          acts.finish(id, 'completed', `${found.length} relevant item(s)`);
        }
      }

      // 5. Evidence ranking and selection. Each non-Microsoft source keeps up to three slots so
      // framework controls and internal policies are not crowded out by documentation results.
      const queryText = [question, ...queries].join(' ');
      const otherSelected = [...new Set(otherEvidence.map((e) => e.sourceKind))].flatMap((kind) =>
        otherEvidence.filter((e) => e.sourceKind === kind).slice(0, OTHER_SOURCE_SLOTS),
      );
      const learnSlots = Math.max(3, req.profile.maxEvidenceItems - otherSelected.length);
      selected = [...rankEvidence(learnEvidence, question, queries, learnSlots), ...otherSelected];
      events.evidence(selected.map((e, i) => toCitation(e, i + 1, false)));

      const learnRelevant = hasRelevantEvidence(learnEvidence, queryText);
      const preliminary = this.sourceChecks({
        learnRequired,
        learnConfigured: req.learn !== null,
        learnUnavailableReason: req.learnUnavailableReason,
        learnAttempts,
        learnFailures,
        learnErrors,
        learnEvidenceCount: learnEvidence.length,
        learnRelevant,
        learnCited: null,
        complianceRequired,
        otherSources,
        otherChecks,
        internalSources: req.internalSources ?? [],
        internalChecks,
        citedKinds: null,
      });

      // 6. Grounded generation
      const generationId = acts.start(
        'generation',
        selected.length > 0
          ? `Generating answer grounded in ${selected.length} source(s)`
          : 'Generating answer (no sources retrieved)',
      );
      const messages: ChatMessage[] = [
        {
          role: 'system',
          content: buildSystemPrompt({
            profileInstructions: req.profile.instructions,
            language,
            sourceChecks: preliminary,
            now: new Date(),
            hasEvidence: selected.length > 0,
          }),
        },
        ...history,
        {
          role: 'user',
          content: buildUserTurn({
            question,
            evidenceBlocks: renderEvidenceBlocks(selected),
            attachmentBlocks: renderAttachmentBlocks(attachments, 60_000),
          }),
        },
      ];
      let cancelled = false;
      try {
        for await (const chunk of req.provider.streamChat({
          model: req.model.deploymentName,
          messages,
          temperature: req.profile.temperature ?? undefined,
          maxOutputTokens: req.model.maxOutputTokens ?? undefined,
          signal: req.signal,
        })) {
          if (chunk.type === 'text') {
            content += chunk.text;
            events.delta(chunk.text);
          } else if (chunk.type === 'usage') {
            addUsage(usage, chunk.usage);
          }
        }
        if (req.signal.aborted) throw new AiProviderError('Request aborted', 'aborted');
        acts.finish(generationId, 'completed', `${usage.outputTokens} output tokens`);
      } catch (error) {
        if (isAbort(error, req.signal)) {
          cancelled = true;
          acts.finish(generationId, 'failed', 'Stopped by user');
        } else {
          const msg = error instanceof Error ? error.message : 'AI provider error';
          acts.finish(generationId, 'failed', msg.slice(0, 300));
          fail(msg, error instanceof AiProviderError ? `ai_${error.code}` : 'ai_error', error);
        }
      }

      // 7. Validation
      const validationId = acts.start(
        'validation',
        'Validating citations, links and control identifiers',
      );
      // Links inside retrieved content are only trusted when they point to the publisher's own
      // host or a Microsoft domain; otherwise poisoned content could smuggle links into answers.
      const trustedHosts = new Set(
        selected.map((e) => hostOf(e.url)).filter((h): h is string => !!h),
      );
      const allowedUrls = [
        ...selected.map((e) => e.url),
        ...selected
          .flatMap((e) => extractUrls(e.content))
          .filter((u) => isTrustedLinkHost(hostOf(u), trustedHosts)),
        ...extractUrls(question),
      ];
      const validation = validateAnswer({
        answer: content,
        validIndices: new Set(selected.map((_, i) => i + 1)),
        allowedUrls,
        evidenceText: [
          ...selected.map((e) => `${e.title}\n${e.content}`),
          ...attachments.map((a) => a.content),
        ].join('\n'),
        knownControlIds: selected.map((e) => e.controlId).filter((c): c is string => !!c),
      });
      content = validation.content;
      const citations = selected.map((e, i) =>
        toCitation(e, i + 1, validation.citedIndices.has(i + 1)),
      );
      const cited = citations.filter((c) => c.cited);

      const finalChecks = this.sourceChecks({
        learnRequired,
        learnConfigured: req.learn !== null,
        learnUnavailableReason: req.learnUnavailableReason,
        learnAttempts,
        learnFailures,
        learnErrors,
        learnEvidenceCount: learnEvidence.length,
        learnRelevant,
        learnCited: {
          cited: cited.filter((c) => c.sourceKind === 'microsoft-learn').length,
          provided: citations.filter((c) => c.sourceKind === 'microsoft-learn').length,
          invalidRemoved: validation.invalidMarkers.length,
          cancelled,
        },
        complianceRequired,
        otherSources,
        otherChecks,
        internalSources: req.internalSources ?? [],
        internalChecks,
        citedKinds: new Set(cited.map((c) => c.sourceKind)),
      });

      // Flags and notices derived from evidence and validation (application logic).
      const citedFlags = new Set(cited.flatMap((c) => c.flags));
      if (citedFlags.has('preview')) {
        flags.add('preview_feature');
        notices.push(
          'A cited source describes functionality that is (or was) in preview. Check its current status before production use.',
        );
      }
      if (citedFlags.has('deprecated') || citedFlags.has('retired')) {
        flags.add('deprecated_or_retired_feature');
        notices.push(
          'A cited source mentions deprecation or retirement. Check the lifecycle of the affected feature.',
        );
      }
      if (citedFlags.has('licensing')) flags.add('licensing_requirements_mentioned');

      const unavailable = finalChecks.filter((c) => c.status === 'source_unavailable');
      if (unavailable.length > 0) {
        flags.add('source_unavailable');
        const learnDown = unavailable.find((c) => c.source === 'microsoft-learn');
        if (learnDown) {
          notices.push(
            `Microsoft Learn could not be consulted (${learnDown.detail}). This answer is not verified against official Microsoft documentation.`,
          );
        }
        const others = unavailable.filter((c) => c.source !== 'microsoft-learn');
        if (others.length > 0) {
          notices.push(
            `${others.map((c) => c.label).join(', ')} could not be consulted: no content is available in the knowledge base. Alignment with these sources was not verified.`,
          );
        }
      }
      if (finalChecks.some((c) => c.status === 'insufficient_evidence')) {
        flags.add('insufficient_evidence');
        notices.push(
          'The retrieved documentation did not contain relevant evidence for (part of) this question. Treat uncited statements as unverified.',
        );
      }
      if (validation.invalidMarkers.length > 0) {
        flags.add('invalid_citations_removed');
        notices.push(
          `${validation.invalidMarkers.length} citation marker(s) that did not refer to a retrieved source were removed.`,
        );
      }
      if (validation.removedLinks.length > 0) {
        flags.add('unverified_links_removed');
        notices.push(
          `${validation.removedLinks.length} link(s) that were not part of the retrieved sources were removed.`,
        );
      }
      if (validation.unverifiedControlIds.length > 0) {
        flags.add('unverified_control_identifiers');
        notices.push(
          `The answer mentions framework identifiers that do not appear in any retrieved source (${validation.unverifiedControlIds.join(', ')}). Verify them against the official framework publication.`,
        );
      }
      if (selected.length > 0 && validation.uncitedStatements > validation.citedStatements) {
        notices.push(
          `${validation.uncitedStatements} of ${validation.uncitedStatements + validation.citedStatements} statements have no citation. Treat uncited statements as unverified.`,
        );
      }
      if (cancelled) notices.push('Generation was stopped before the answer was complete.');
      acts.finish(
        validationId,
        'completed',
        `${validation.validMarkerCount} valid citation(s), ${validation.invalidMarkers.length} removed, ${validation.removedLinks.length} link(s) removed`,
      );

      return {
        status: cancelled ? 'cancelled' : 'completed',
        content,
        citations,
        evidence: selected,
        classification,
        activities: acts.list,
        usage,
        verification: {
          sources: finalChecks,
          citationValidation: {
            validCitationMarkers: validation.validMarkerCount,
            invalidCitationMarkersRemoved: validation.invalidMarkers,
            citedStatements: validation.citedStatements,
            uncitedStatements: validation.uncitedStatements,
            unverifiedLinksRemoved: validation.removedLinks,
            unverifiedControlIdentifiers: validation.unverifiedControlIds,
          },
          flags: [...flags],
          notices,
        },
      };
    } catch (error) {
      if (error instanceof ResearchError) throw error;
      if (isAbort(error, req.signal)) return fail('Cancelled', 'cancelled', error);
      return fail(
        error instanceof Error ? error.message : 'Research failed',
        'research_failed',
        error,
      );
    }
  }

  /** Derives per-source verification status from retrieval and validation results. */
  private sourceChecks(p: {
    learnRequired: boolean;
    learnConfigured: boolean;
    learnUnavailableReason: string | null;
    learnAttempts: number;
    learnFailures: number;
    learnErrors: string[];
    learnEvidenceCount: number;
    learnRelevant: boolean;
    learnCited: {
      cited: number;
      provided: number;
      invalidRemoved: number;
      cancelled: boolean;
    } | null;
    complianceRequired: boolean;
    otherSources: readonly KnowledgeSource[];
    otherChecks: SourceCheckInput[];
    internalSources: readonly KnowledgeSource[];
    internalChecks: SourceCheckInput[];
    citedKinds: Set<string> | null;
  }): SourceCheck[] {
    const checks: SourceCheck[] = [];
    const learnLabel = 'Microsoft Learn (official documentation)';
    if (!p.learnRequired) {
      checks.push({
        source: 'microsoft-learn',
        label: learnLabel,
        status: 'not_applicable',
        detail: 'Not needed for this question',
      });
    } else if (!p.learnConfigured) {
      checks.push({
        source: 'microsoft-learn',
        label: learnLabel,
        status: 'source_unavailable',
        detail: p.learnUnavailableReason ?? 'Microsoft Learn is not configured',
      });
    } else if (p.learnAttempts > 0 && p.learnFailures === p.learnAttempts) {
      checks.push({
        source: 'microsoft-learn',
        label: learnLabel,
        status: 'source_unavailable',
        detail: `Retrieval failed: ${p.learnErrors[0]?.slice(0, 200) ?? 'unknown error'}`,
      });
    } else if (p.learnEvidenceCount === 0 || !p.learnRelevant) {
      checks.push({
        source: 'microsoft-learn',
        label: learnLabel,
        status: 'insufficient_evidence',
        detail:
          p.learnEvidenceCount === 0
            ? 'No documentation found'
            : 'Retrieved documentation is not relevant to the question',
      });
    } else if (!p.learnCited) {
      checks.push({
        source: 'microsoft-learn',
        label: learnLabel,
        status: p.learnFailures > 0 ? 'partially_verified' : 'verified',
        detail: `${p.learnEvidenceCount} documentation result(s) retrieved`,
      });
    } else {
      const reasons: string[] = [];
      if (p.learnFailures > 0)
        reasons.push(`${p.learnFailures} of ${p.learnAttempts} searches failed`);
      if (p.learnCited.cited === 0)
        reasons.push('the answer does not cite the retrieved documentation');
      if (p.learnCited.invalidRemoved > 0) reasons.push('invalid citations were removed');
      if (p.learnCited.cancelled) reasons.push('generation was stopped');
      checks.push({
        source: 'microsoft-learn',
        label: learnLabel,
        status: reasons.length > 0 ? 'partially_verified' : 'verified',
        detail:
          reasons.length > 0
            ? `Partially verified: ${reasons.join('; ')}`
            : `${p.learnCited.cited} of ${p.learnCited.provided} retrieved source(s) cited`,
      });
    }

    for (const source of p.internalSources) {
      const check = p.internalChecks.find((c) => c.source === source);
      if (!check) {
        checks.push({
          source: source.kind,
          label: source.label,
          status: 'not_applicable',
          detail: 'Not consulted for this question',
        });
      } else if (!check.available) {
        // Internal knowledge is optional: missing content is not a verification gap.
        checks.push({
          source: source.kind,
          label: source.label,
          status: 'not_applicable',
          detail: check.detail,
        });
      } else if (check.found === 0) {
        checks.push({
          source: source.kind,
          label: source.label,
          status: 'insufficient_evidence',
          detail: 'No relevant internal content found',
        });
      } else {
        const cited = p.citedKinds?.has(source.kind);
        checks.push({
          source: source.kind,
          label: source.label,
          status: p.citedKinds === null || cited ? 'verified' : 'partially_verified',
          detail: `${check.found} item(s) retrieved${p.citedKinds !== null && !cited ? '; not cited in the answer' : ''}`,
        });
      }
    }

    for (const source of p.otherSources) {
      if (!p.complianceRequired) {
        checks.push({
          source: source.kind,
          label: source.label,
          status: 'not_applicable',
          detail: 'Not relevant to this question',
        });
        continue;
      }
      const check = p.otherChecks.find((c) => c.source === source);
      if (!check || !check.available) {
        checks.push({
          source: source.kind,
          label: source.label,
          status: 'source_unavailable',
          detail: check?.detail ?? 'Not checked',
        });
      } else if (check.found === 0) {
        checks.push({
          source: source.kind,
          label: source.label,
          status: 'insufficient_evidence',
          detail: 'No applicable content found',
        });
      } else {
        const cited = p.citedKinds?.has(source.kind);
        checks.push({
          source: source.kind,
          label: source.label,
          status: p.citedKinds === null ? 'verified' : cited ? 'verified' : 'partially_verified',
          detail: `${check.found} item(s) retrieved${p.citedKinds !== null && !cited ? '; not cited in the answer' : ''}`,
        });
      }
    }
    return checks;
  }
}
