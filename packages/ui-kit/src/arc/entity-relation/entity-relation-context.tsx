"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { PII_SENTINEL } from "../../lib/privacy-obfuscation";
import type { EntityRelationBinding, EntityType } from "../../lib/table-schema";

export type EntityRelationUnavailableReason =
  | "unauthorized"
  | "unregistered"
  | "masked"
  | "missing"
  | "disabled"
  | (string & {});

export interface EntityRelationResolveInput {
  readonly entityType: EntityType;
  readonly entityId: string;
  readonly displayLabel?: string;
  readonly row?: Readonly<Record<string, unknown>>;
  readonly relation?: EntityRelationBinding;
  readonly sourceContext?: string;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface EntityRelationResolution {
  /** True ONLY when the entity is registered, exists/resolvable, and authorized for the current user. */
  readonly navigable: boolean;
  /** Optional canonical/resolved target ID (never emitted into DOM attributes when masked). */
  readonly resolvedId?: string;
  /** Optional semantic href for anchor rendering (stripped when masked or non-navigable). */
  readonly href?: string;
  /** Optional accessible label (scrubbed/omitted when masked). */
  readonly ariaLabel?: string;
  /** Optional native tooltip (scrubbed/omitted when masked). */
  readonly title?: string;
  /** Optional custom navigation handler; overrides `resolver.navigate` when provided. */
  readonly onNavigate?: () => void;
  /** Diagnostic reason when `navigable` is false. */
  readonly reason?: EntityRelationUnavailableReason;
}

export interface EntityRelationResolver {
  /** Resolve authorization, route href, and navigation behavior for an entity reference. */
  readonly resolve: (input: EntityRelationResolveInput) => EntityRelationResolution;
  /** Optional default navigation handler called when `resolution.onNavigate` is not provided. */
  readonly navigate?: (
    input: EntityRelationResolveInput,
    resolution: EntityRelationResolution,
  ) => void;
  /** Whether privacy masking / redaction is globally enabled in the host application. */
  readonly isPrivacyMasked?: boolean;
  /**
   * Optional predicate determining whether a given `entityType` is privacy-sensitive
   * when `isPrivacyMasked` is true. Defaults to `true` for all entity types when omitted.
   */
  readonly isEntityTypeSensitive?: (entityType: EntityType) => boolean;
  /** Optional tooltip scrubber applied when privacy masking is active. */
  readonly scrubTooltip?: (text: string) => string;
  /**
   * Optional display value masker applied when privacy masking is active and
   * `EntityRelationValue` renders a plain `label` without custom `children`.
   */
  readonly maskDisplayValue?: (value: string, entityType: EntityType) => string;
  /** Optional list of registered entity types (used for introspection and boundary enforcement). */
  readonly registeredEntityTypes?: readonly EntityType[];
}

export interface ResolvedEntityRelationState extends EntityRelationResolution {
  readonly isMasked: boolean;
  readonly navigate: () => void;
}

const REDACTED_PATTERNS = [
  /\*{2,}/,
  /[•●▪]{2,}/,
  /█{2,}/,
  /\[(?:redacted|masked|hidden)\]/i,
  /^(?:已脱敏|已隐藏|脱敏数据)$/,
  /^[\p{L}\p{N}]{1,3}\*+$/u,
  /^[\p{L}\p{N}]{1,3}\*[\p{L}\p{N}]{1,3}$/u,
  /\*[\p{L}\p{N}-]*\*/u,
];

/**
 * Detects whether a text value contains privacy obfuscation sentinels or explicit/partial redaction placeholders.
 */
export function isMaskedOrRedactedValue(value: unknown): boolean {
  if (typeof value !== "string") return false;
  if (!value) return false;
  if (value.includes(PII_SENTINEL) || value.includes("\u2061")) {
    return true;
  }
  const trimmed = value.trim();
  if (!trimmed) return false;
  return REDACTED_PATTERNS.some((re) => re.test(trimmed));
}

const EntityRelationContext = createContext<EntityRelationResolver | null>(null);
const EntityRelationBeforeNavigateContext = createContext<(() => void) | null>(null);

export interface EntityRelationProviderProps {
  readonly resolver: EntityRelationResolver | null;
  /** Optional hook executed before any nested EntityRelationValue navigates (e.g. closing a modal). */
  readonly onBeforeNavigate?: () => void;
  readonly children: ReactNode;
}

export function EntityRelationProvider({
  resolver,
  onBeforeNavigate,
  children,
}: EntityRelationProviderProps) {
  const parentBeforeNavigate = useContext(EntityRelationBeforeNavigateContext);
  const composedBeforeNavigate = useMemo(() => {
    if (!onBeforeNavigate && !parentBeforeNavigate) return null;
    return () => {
      onBeforeNavigate?.();
      parentBeforeNavigate?.();
    };
  }, [onBeforeNavigate, parentBeforeNavigate]);

  return (
    <EntityRelationContext.Provider value={resolver}>
      <EntityRelationBeforeNavigateContext.Provider value={composedBeforeNavigate}>
        {children}
      </EntityRelationBeforeNavigateContext.Provider>
    </EntityRelationContext.Provider>
  );
}

export function useEntityRelationResolver(): EntityRelationResolver | null {
  return useContext(EntityRelationContext);
}

export function useEntityRelationBeforeNavigate(): (() => void) | null {
  return useContext(EntityRelationBeforeNavigateContext);
}

export interface UseResolvedEntityRelationOptions {
  readonly disabled?: boolean;
  /** Explicitly flag this value as privacy-masked/redacted (monotonic: cannot unmask a globally masked or redacted value). */
  readonly masked?: boolean;
}

const NOOP = () => {};

/**
 * Resolves an entity reference against the injected `EntityRelationProvider` resolver,
 * enforcing privacy masking, row-level availability, and permission-aware degradation.
 */
export function useResolvedEntityRelation(
  input: EntityRelationResolveInput | null,
  options?: UseResolvedEntityRelationOptions,
): ResolvedEntityRelationState {
  const resolver = useEntityRelationResolver();
  const disabled = options?.disabled ?? false;
  const explicitMasked = options?.masked === true;

  return useMemo<ResolvedEntityRelationState>(() => {
    if (!input) {
      return {
        navigable: false,
        reason: "missing",
        isMasked: explicitMasked,
        navigate: NOOP,
      };
    }

    const entityType = input.entityType.trim();
    const entityId = input.entityId.trim();

    const valueMasked =
      isMaskedOrRedactedValue(input.displayLabel) ||
      isMaskedOrRedactedValue(entityId);
    const contextMasked = Boolean(
      resolver?.isPrivacyMasked &&
        (resolver.isEntityTypeSensitive
          ? resolver.isEntityTypeSensitive(entityType)
          : true),
    );
    const isMasked = Boolean(explicitMasked || valueMasked || contextMasked);

    if (disabled) {
      return {
        navigable: false,
        reason: "disabled",
        isMasked,
        navigate: NOOP,
      };
    }

    if (!entityType || !entityId) {
      return {
        navigable: false,
        reason: "missing",
        isMasked,
        navigate: NOOP,
      };
    }

    const availabilityField = input.relation?.availabilityField;
    if (availabilityField && input.row && input.row[availabilityField] === false) {
      return {
        navigable: false,
        reason: "unauthorized",
        isMasked,
        navigate: NOOP,
      };
    }

    if (isMasked) {
      return {
        navigable: false,
        reason: "masked",
        isMasked: true,
        navigate: NOOP,
      };
    }

    if (!resolver) {
      return {
        navigable: false,
        reason: "unregistered",
        isMasked: false,
        navigate: NOOP,
      };
    }

    const normalizedInput: EntityRelationResolveInput = {
      ...input,
      entityType,
      entityId,
    };
    const rawResolution = resolver.resolve(normalizedInput);

    if (!rawResolution.navigable) {
      return {
        navigable: false,
        reason: rawResolution.reason ?? "unauthorized",
        isMasked: false,
        navigate: NOOP,
      };
    }

    const navigate = () => {
      if (rawResolution.onNavigate) {
        rawResolution.onNavigate();
        return;
      }
      resolver.navigate?.(normalizedInput, rawResolution);
    };

    return {
      navigable: true,
      resolvedId: rawResolution.resolvedId,
      href: rawResolution.href,
      title: rawResolution.title,
      ariaLabel: rawResolution.ariaLabel,
      onNavigate: rawResolution.onNavigate,
      isMasked: false,
      navigate,
    };
  }, [disabled, explicitMasked, input, resolver]);
}
