import type { KnowledgeSourceKind } from '@atlas365/shared-types';
import type { Evidence } from '@atlas365/source-connectors';

/**
 * A knowledge source other than Microsoft Learn (compliance frameworks, organisation policies,
 * internal knowledge). The orchestrator asks each relevant source whether it can contribute
 * evidence; availability is determined by the source implementation (for example by checking
 * whether framework content has been ingested), never by the model.
 */
export interface KnowledgeSource {
  kind: KnowledgeSourceKind;
  label: string;
  /** Whether the source has content that can be searched. */
  availability(): Promise<{ available: boolean; detail: string }>;
  search(query: string, signal?: AbortSignal): Promise<Evidence[]>;
}

/**
 * A source whose content is not available in this deployment. Used for compliance frameworks until
 * the Phase 2 compliance engine is implemented, so that the answer transparently reports that the
 * source could not be consulted instead of silently skipping it.
 */
export class UnavailableKnowledgeSource implements KnowledgeSource {
  constructor(
    readonly kind: KnowledgeSourceKind,
    readonly label: string,
    private readonly reason: string,
  ) {}

  async availability() {
    return { available: false, detail: this.reason };
  }

  async search(): Promise<Evidence[]> {
    return [];
  }
}
