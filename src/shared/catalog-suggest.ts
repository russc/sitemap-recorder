/**
 * Suggestions that combine signature learning with the per-origin component catalog.
 */
import type { ComponentCatalog } from './catalog';
import { blockForComponentName } from './catalog';
import { isCatalogPropertyName } from './catalog-nest';
import { suggest, type Suggestion } from './learning';
import type { Signature } from './signature';
import { confidenceOf, MEDIUM_CONFIDENCE } from './signature';
import type { ElementKind, LearnedExample } from './types';
import { nameKey } from './types';

export interface SuggestMarkContext {
  /** Marked component that contains this element, if any */
  parentComponentName?: string;
}

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

function propMatchesHeuristic(prop: string, signature: Signature): boolean {
  const p = prop.toLowerCase();
  const tag = signature.tag.toLowerCase();
  if (HEADING_TAGS.has(tag) && /head(ing)?|title|headline/.test(p)) return true;
  if (tag === 'img' && /image|photo|picture|background/.test(p)) return true;
  if (tag === 'a' && /link|cta|url|href/.test(p)) return true;
  if (tag === 'p' && /body|text|description|subheading|subtitle/.test(p)) return true;
  if (tag === 'button' && /cta|label|button/.test(p)) return true;
  return false;
}

function guessCatalogProperty(
  catalog: ComponentCatalog,
  componentName: string,
  signature: Signature,
): string | undefined {
  const block = blockForComponentName(catalog, componentName);
  if (!block?.props.length) return undefined;
  for (const prop of block.props) {
    if (propMatchesHeuristic(prop, signature)) return prop;
  }
  return block.props[0];
}

function catalogPropertySuggestion(
  catalog: ComponentCatalog,
  parentComponentName: string,
  signature: Signature,
): Suggestion | null {
  const propName = guessCatalogProperty(catalog, parentComponentName, signature);
  if (!propName) return null;
  const score = MEDIUM_CONFIDENCE;
  const confidence = confidenceOf(score);
  if (!confidence) return null;
  return {
    name: propName,
    score,
    confidence,
    kind: 'property' satisfies ElementKind,
    alternatives: propertyAlternatives(catalog, parentComponentName, propName),
  };
}

/**
 * Inside a catalog parent, never surface another component card — only properties.
 */
function suggestInsideCatalogParent(
  learned: LearnedExample[],
  catalog: ComponentCatalog,
  parentComponentName: string,
  signature: Signature,
): Suggestion | null {
  const parentBlock = blockForComponentName(catalog, parentComponentName);
  if (!parentBlock) return suggest(learned, signature);

  const fromLearned = suggest(learned, signature);
  if (fromLearned) {
    if (
      fromLearned.kind === 'property' ||
      isCatalogPropertyName(catalog, parentComponentName, fromLearned.name)
    ) {
      return { ...fromLearned, kind: 'property' };
    }
  }

  // Another catalog component label inside a card (e.g. Button inside Card Grid)
  if (fromLearned && blockForComponentName(catalog, fromLearned.name)) {
    return catalogPropertySuggestion(catalog, parentComponentName, signature);
  }

  if (fromLearned && fromLearned.kind !== 'property') {
    return catalogPropertySuggestion(catalog, parentComponentName, signature) ?? null;
  }

  if (fromLearned) return fromLearned;
  return catalogPropertySuggestion(catalog, parentComponentName, signature);
}

/**
 * Best guess for marking an element: learned examples first, then catalog property hints.
 */
export function suggestMark(
  learned: LearnedExample[],
  catalog: ComponentCatalog | null | undefined,
  signature: Signature,
  ctx: SuggestMarkContext = {},
): Suggestion | null {
  if (catalog && ctx.parentComponentName) {
    const inside = suggestInsideCatalogParent(
      learned,
      catalog,
      ctx.parentComponentName,
      signature,
    );
    if (inside) return inside;
    if (blockForComponentName(catalog, ctx.parentComponentName)) return null;
  }

  const fromLearned = suggest(learned, signature);
  if (fromLearned) return fromLearned;

  if (!catalog || !ctx.parentComponentName) return null;
  return catalogPropertySuggestion(catalog, ctx.parentComponentName, signature);
}

function propertyAlternatives(
  catalog: ComponentCatalog,
  componentName: string,
  except: string,
): string[] {
  const block = blockForComponentName(catalog, componentName);
  if (!block) return [];
  const key = nameKey(except);
  return block.props.filter((p) => nameKey(p) !== key);
}