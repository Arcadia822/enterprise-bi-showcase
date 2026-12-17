export const AGENT_GUIDE_FILE_NAME_RE = /^[a-z0-9][a-z0-9._-]*\.md$/;

export function isValidAgentGuideDocFilename(filename: string): boolean {
  return (
    typeof filename === 'string' &&
    AGENT_GUIDE_FILE_NAME_RE.test(filename) &&
    !filename.includes('..')
  );
}

export interface AgentGuideRenderContext {
  readonly origin: string;
  readonly appName: string;
  readonly domainId: string;
  readonly serverVersion: string;
  readonly mcpEndpoint: string;
  readonly deviceAuthorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly revokeEndpoint: string;
  readonly verificationUri: string;
  readonly defaultClientId: string;
  readonly defaultScope: string;
}

export interface AgentGuideDocumentEntry {
  readonly filename: string;
  readonly title?: string;
  readonly render: (ctx: AgentGuideRenderContext) => string;
}

export interface DomainAgentGuideExtension {
  readonly appName?: string;
  readonly mcpGuideNotes?: string;
  readonly docs?: readonly AgentGuideDocumentEntry[];
}
