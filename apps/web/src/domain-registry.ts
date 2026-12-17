import type { BiDomainPlugin } from '@local-bi/contracts';
import {
  activeDomainAliases,
  activeDomainId,
  activeDomainPlugin,
} from 'virtual:active-domain-plugin';

const SUPPORTED_DOMAIN_IDS = new Set<string>([activeDomainId, ...activeDomainAliases]);

export { activeDomainId };

export function resolveDomainPlugin(domainId: string = activeDomainId): BiDomainPlugin {
  const normalized = (domainId ?? '').trim() || activeDomainId;
  if (!SUPPORTED_DOMAIN_IDS.has(normalized)) {
    throw new Error(
      `Unsupported VITE_BI_DOMAIN "${domainId}" (this bundle was compiled exclusively for "${activeDomainId}")`,
    );
  }
  return activeDomainPlugin;
}
