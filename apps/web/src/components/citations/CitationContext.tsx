import { createContext, useContext } from 'react';
import type { Citation } from '@atlas365/shared-types';

export interface CitationContextValue {
  openCitation: (citation: Citation) => void;
}

/** Lets citation markers and source lists open the shared source panel. */
export const CitationContext = createContext<CitationContextValue>({
  openCitation: () => undefined,
});

export function useCitationPanel(): CitationContextValue {
  return useContext(CitationContext);
}
