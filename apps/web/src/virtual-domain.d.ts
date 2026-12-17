declare module 'virtual:active-domain-plugin' {
  import type { CoreAppDomainPlugin } from '@local-bi/contracts';

  export const activeDomainId: string;
  export const activeDomainAliases: readonly string[];
  export const activeDomainPlugin: CoreAppDomainPlugin;
}
