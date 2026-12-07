/** Test-only fixture builders. Never import from production code. */
import { vi } from 'vitest';
import {
  PERMISSIONS,
  type AiModel,
  type ApplicationSettings,
  type Citation,
  type ComplianceControl,
  type ComplianceFramework,
  type ControlMapping,
  type CurrentUser,
  type DocumentVersion,
  type FrameworkVersion,
  type ImpactAssessment,
  type IntelligenceItem,
  type IntelligenceItemDetail,
  type IntelligenceSource,
  type Notification,
  type KnowledgeDocument,
  type KnowledgeSource,
  type Message,
  type ResearchActivity,
  type VerificationSummary,
} from '@atlas365/shared-types';

export const IDS = {
  conversation: '0b6f2c1e-7a3d-4c5e-9f10-1a2b3c4d5e6f',
  user: '1c7a3d2f-8b4e-4d6f-8a21-2b3c4d5e6f70',
  assistant: '2d8b4e3a-9c5f-4e7a-9b32-3c4d5e6f7081',
  run: '3e9c5f4b-ad6a-4f8b-8c43-4d5e6f708192',
  oldAssistant: '4fad6a5c-be7b-4a9c-9d54-5e6f708192a3',
  source: '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
  frameworkSource: '5b2c3d4e-5f6a-4b7c-9d8e-9f0a1b2c3d4e',
  websiteSource: '5c3d4e5f-6a7b-4c8d-8e9f-0a1b2c3d4e5f',
  document: '6a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
  documentVersion: '6b2c3d4e-5f6a-4b7c-9d8e-9f0a1b2c3d4e',
  framework: '7a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
  restrictedFramework: '7b2c3d4e-5f6a-4b7c-9d8e-9f0a1b2c3d4e',
  frameworkVersion: '7c3d4e5f-6a7b-4c8d-8e9f-0a1b2c3d4e5f',
  control: '8a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
  otherControl: '8b2c3d4e-5f6a-4b7c-9d8e-9f0a1b2c3d4e',
  mapping: '9a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
  provider: '9b2c3d4e-5f6a-4b7c-9d8e-9f0a1b2c3d4e',
  chatModel: '9c3d4e5f-6a7b-4c8d-8e9f-0a1b2c3d4e5f',
  embeddingModel: '9d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a',
  intelligenceSource: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
  intelligenceItem: 'a2b3c4d5-e6f7-4a8b-9c0d-1e2f3a4b5c6d',
  assessment: 'a3b4c5d6-e7f8-4a9b-8c1d-2e3f4a5b6c7d',
  notification: 'a4b5c6d7-e8f9-4a0b-9c2d-3e4f5a6b7c8d',
};

const T = '2026-12-01T10:00:00.000Z';

export function currentUser(overrides: Partial<CurrentUser> = {}): CurrentUser {
  return {
    id: '6b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e',
    displayName: 'Megan Bowen',
    email: 'megan@contoso.test',
    roles: ['Reader'],
    permissions: [
      'assistant:use',
      'conversations:read-own',
      'knowledge:read',
      'compliance:read',
      'intelligence:read',
    ],
    authMode: 'development',
    ...overrides,
  };
}

export const readerUser = (): CurrentUser => currentUser();
export const adminUser = (): CurrentUser =>
  currentUser({ roles: ['Administrator'], permissions: [...PERMISSIONS] });

export function knowledgeSource(overrides: Partial<KnowledgeSource> = {}): KnowledgeSource {
  return {
    id: IDS.source,
    name: 'IT runbooks',
    description: 'Operational runbooks',
    type: 'upload',
    category: 'internal-knowledge',
    classification: 'internal',
    domains: [],
    websiteUrls: [],
    allowedRoles: [],
    licenceNotes: null,
    enabled: true,
    syncIntervalHours: null,
    lastSyncedAt: null,
    lastSyncStatus: 'never',
    documentCount: 3,
    createdAt: T,
    updatedAt: T,
    ...overrides,
  };
}

export function documentVersion(overrides: Partial<DocumentVersion> = {}): DocumentVersion {
  return {
    id: IDS.documentVersion,
    versionNumber: 1,
    status: 'indexed',
    contentHash: 'sha256:0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0',
    sizeBytes: 20480,
    mediaType: 'application/pdf',
    pageCount: 4,
    chunkCount: 12,
    embeddedChunkCount: 12,
    embeddingModel: 'text-embedding-3-small',
    publishedAt: null,
    effectiveAt: null,
    modifiedAt: null,
    retrievedAt: T,
    indexedAt: T,
    supersededAt: null,
    attempts: 1,
    error: null,
    createdAt: T,
    ...overrides,
  };
}

export function knowledgeDocument(overrides: Partial<KnowledgeDocument> = {}): KnowledgeDocument {
  return {
    id: IDS.document,
    sourceId: IDS.source,
    sourceName: 'IT runbooks',
    title: 'Mailbox migration runbook',
    originalUri: 'upload://mailbox-migration.pdf',
    classification: 'internal',
    status: 'indexed',
    frameworkVersionId: null,
    currentVersion: documentVersion(),
    versionCount: 1,
    createdAt: T,
    updatedAt: T,
    ...overrides,
  };
}

export function frameworkVersion(overrides: Partial<FrameworkVersion> = {}): FrameworkVersion {
  return {
    id: IDS.frameworkVersion,
    frameworkId: IDS.framework,
    frameworkKey: 'nist-sp-800-53',
    frameworkName: 'NIST SP 800-53',
    version: 'Rev. 5',
    publicationDate: '2020-09-23',
    effectiveDate: null,
    lifecycleStatus: 'current',
    officialSourceUrl: null,
    lastVerifiedAt: null,
    importFormat: 'oscal-catalog',
    importedAt: T,
    controlCount: 1189,
    documentId: null,
    indexStatus: 'indexed',
    previousVersionId: null,
    createdAt: T,
    ...overrides,
  };
}

export function complianceFramework(
  overrides: Partial<ComplianceFramework> = {},
): ComplianceFramework {
  return {
    id: IDS.framework,
    key: 'nist-sp-800-53',
    name: 'NIST SP 800-53',
    publisher: 'NIST',
    description: '',
    family: 'nist',
    officialSourceUrl: 'https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final',
    licenceType: 'public',
    licenceNotes: null,
    versions: [frameworkVersion()],
    createdAt: T,
    updatedAt: T,
    ...overrides,
  };
}

export function complianceControl(overrides: Partial<ComplianceControl> = {}): ComplianceControl {
  return {
    id: IDS.control,
    frameworkVersionId: IDS.frameworkVersion,
    frameworkKey: 'nist-sp-800-53',
    frameworkName: 'NIST SP 800-53',
    version: 'Rev. 5',
    controlId: 'AC-2',
    parentControlId: null,
    title: 'Account Management',
    description: null,
    requirement: 'Manage system accounts.',
    recommendation: null,
    implementationGuidance: null,
    applicability: null,
    requirementLevel: 'mandatory',
    relatedProducts: [],
    sourceLocation: null,
    lastVerifiedAt: null,
    ...overrides,
  };
}

export function controlMapping(overrides: Partial<ControlMapping> = {}): ControlMapping {
  return {
    id: IDS.mapping,
    from: {
      id: IDS.control,
      controlId: 'AC-2',
      title: 'Account Management',
      frameworkName: 'NIST SP 800-53',
      version: 'Rev. 5',
    },
    to: {
      id: IDS.otherControl,
      controlId: '5.18.1',
      title: 'Toegangsbeheer',
      frameworkName: 'BIO2',
      version: '1.0',
    },
    relationship: 'related',
    origin: 'official',
    status: 'approved',
    rationale: null,
    sourceReference: 'Publisher mapping table',
    createdBy: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: T,
    ...overrides,
  };
}

export function aiModel(overrides: Partial<AiModel> = {}): AiModel {
  return {
    id: IDS.chatModel,
    providerId: IDS.provider,
    providerName: 'Azure OpenAI',
    displayName: 'GPT',
    deploymentName: 'gpt',
    purpose: 'chat',
    supportsStructuredOutput: true,
    maxOutputTokens: null,
    inputCostPerMillionTokens: null,
    outputCostPerMillionTokens: null,
    isDefault: true,
    enabled: true,
    available: true,
    createdAt: T,
    updatedAt: T,
    ...overrides,
  };
}

export function applicationSettings(
  overrides: Partial<ApplicationSettings> = {},
): ApplicationSettings {
  return {
    conversationRetentionDays: null,
    researchRunRetentionDays: null,
    auditLogRetentionDays: null,
    redactSecretsBeforeAi: true,
    defaultProfileKey: 'general',
    embeddingModelId: null,
    ...overrides,
  };
}

export function intelligenceSource(
  overrides: Partial<IntelligenceSource> = {},
): IntelligenceSource {
  return {
    id: IDS.intelligenceSource,
    key: 'm365-roadmap',
    name: 'Microsoft 365 roadmap',
    description: 'Public Microsoft 365 roadmap',
    kind: 'm365-roadmap',
    endpoint: 'https://www.microsoft.com/releasecommunications/api/v1/m365',
    category: 'update',
    enabled: false,
    syncIntervalHours: 24,
    lastSyncedAt: null,
    lastSyncStatus: 'never',
    lastError: null,
    baselineCompletedAt: null,
    itemCount: 0,
    ...overrides,
  };
}

export function intelligenceItem(overrides: Partial<IntelligenceItem> = {}): IntelligenceItem {
  return {
    id: IDS.intelligenceItem,
    sourceId: IDS.intelligenceSource,
    sourceName: 'Microsoft 365 roadmap',
    externalId: '412345',
    category: 'update',
    title: 'Exchange Online: retirement of Basic authentication for SMTP AUTH',
    summary: 'Basic authentication for SMTP AUTH will be retired.',
    url: 'https://www.microsoft.com/microsoft-365/roadmap?id=412345',
    products: ['Exchange'],
    domains: ['exchange-online'],
    status: 'In development',
    releasePhases: ['General Availability'],
    severity: null,
    flags: ['deprecation', 'preview'],
    publishedAt: null,
    modifiedAt: '2026-11-20T00:00:00.000Z',
    plannedDate: 'March CY2027',
    firstSeenAt: T,
    lastSeenAt: T,
    version: 2,
    removedAt: null,
    ...overrides,
  };
}

export function impactAssessment(overrides: Partial<ImpactAssessment> = {}): ImpactAssessment {
  return {
    id: IDS.assessment,
    itemId: IDS.intelligenceItem,
    status: 'completed',
    content: 'Applications that send mail with SMTP AUTH must move to OAuth [1].',
    citations: [
      citation({
        index: 1,
        sourceKind: 'intelligence-feed',
        title: 'Roadmap item 412345',
        publisher: 'Microsoft 365 roadmap',
        url: '/intelligence/items/a2b3c4d5-e6f7-4a8b-9c0d-1e2f3a4b5c6d',
      }),
    ],
    verification: null,
    error: null,
    createdBy: 'Megan Bowen',
    createdAt: T,
    ...overrides,
  };
}

export function intelligenceItemDetail(
  overrides: Partial<IntelligenceItemDetail> = {},
): IntelligenceItemDetail {
  return {
    ...intelligenceItem(),
    versions: [
      { version: 1, retrievedAt: '2026-11-01T00:00:00.000Z', changes: [] },
      {
        version: 2,
        retrievedAt: T,
        changes: [
          { field: 'plannedDate', from: 'January CY2027', to: 'March CY2027' },
          { field: 'releasePhases', from: ['Preview'], to: ['General Availability'] },
        ],
      },
    ],
    assessments: [],
    ...overrides,
  };
}

export function notification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: IDS.notification,
    kind: 'deprecation',
    title: 'Basic authentication for SMTP AUTH will be retired',
    body: 'Planned for March CY2027.',
    itemId: IDS.intelligenceItem,
    read: false,
    createdAt: T,
    ...overrides,
  };
}

type MockHandler = (init: RequestInit | undefined, url: string) => unknown;

/**
 * Stubs `fetch` with handlers keyed by "METHOD /api/path" (with or without the query string).
 * A handler returns a Response or a JSON-serialisable body; unknown requests get a 404.
 */
export function mockFetch(handlers: Record<string, MockHandler>) {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const handler = handlers[`${method} ${url}`] ?? handlers[`${method} ${url.split('?')[0]}`];
    if (!handler) {
      return json(
        { statusCode: 404, error: 'Not Found', message: `No mock for ${method} ${url}` },
        404,
      );
    }
    const result = await handler(init, url);
    return result instanceof Response ? result : json(result);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export function citation(overrides: Partial<Citation> = {}): Citation {
  return {
    index: 1,
    sourceKind: 'microsoft-learn',
    evidenceKind: 'documentation',
    title: 'Configure Conditional Access policies',
    publisher: 'Microsoft Learn',
    url: 'https://learn.microsoft.com/entra/identity/conditional-access/overview',
    section: 'Policy components',
    pageNumber: null,
    controlId: null,
    frameworkVersion: null,
    publishedAt: null,
    modifiedAt: '2026-10-01T00:00:00.000Z',
    retrievedAt: '2026-12-01T10:00:00.000Z',
    excerpt: 'Conditional Access policies are if-then statements.',
    toolName: 'microsoft_docs_search',
    serverName: 'Microsoft Learn',
    flags: [],
    cited: true,
    ...overrides,
  };
}

export function message(overrides: Partial<Message> = {}): Message {
  return {
    id: IDS.assistant,
    conversationId: IDS.conversation,
    role: 'assistant',
    content: 'Answer',
    status: 'complete',
    errorMessage: null,
    profileKey: 'general',
    modelId: null,
    researchRunId: IDS.run,
    citations: [],
    verification: null,
    attachments: [],
    createdAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

export function activity(overrides: Partial<ResearchActivity> = {}): ResearchActivity {
  return {
    id: 'act-1',
    kind: 'retrieval',
    label: 'Searching Microsoft Learn: “conditional access”',
    status: 'running',
    detail: null,
    toolName: 'microsoft_docs_search',
    serverName: 'Microsoft Learn',
    startedAt: '2026-12-01T10:00:00.000Z',
    finishedAt: null,
    ...overrides,
  };
}

export function verification(overrides: Partial<VerificationSummary> = {}): VerificationSummary {
  return {
    sources: [],
    citationValidation: {
      validCitationMarkers: 0,
      invalidCitationMarkersRemoved: [],
      citedStatements: 0,
      uncitedStatements: 0,
      unverifiedLinksRemoved: [],
      unverifiedControlIdentifiers: [],
    },
    flags: [],
    notices: [],
    ...overrides,
  };
}

/** Builds a fetch Response whose body streams the given text chunks. */
export function streamResponse(chunks: string[], init: ResponseInit = {}): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
    ...init,
  });
}

export function sse(event: { type: string } & Record<string, unknown>): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}
