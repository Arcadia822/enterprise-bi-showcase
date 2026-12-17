import { createContext, useContext, type ReactNode } from 'react';
import type { BiDomainPlugin } from '@local-bi/contracts';

const DomainPluginContext = createContext<BiDomainPlugin | null>(null);

export interface DomainPluginProviderProps {
  readonly plugin: BiDomainPlugin;
  readonly children: ReactNode;
}

export function DomainPluginProvider({ plugin, children }: DomainPluginProviderProps) {
  return <DomainPluginContext.Provider value={plugin}>{children}</DomainPluginContext.Provider>;
}

export function useDomainPlugin(): BiDomainPlugin {
  const ctx = useContext(DomainPluginContext);
  if (!ctx) {
    throw new Error('useDomainPlugin must be rendered inside DomainPluginProvider');
  }
  return ctx;
}
