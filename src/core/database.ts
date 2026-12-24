// Etude databases: the public surface. The rules live in the database-* modules.
export {
  type ActionPropValue, type Aggregation, AGGREGATIONS, type AutomationTrigger, type CellValue, type ChartConfig,
  type ChartReferenceLine, type ConditionalColorRule, CURRENCIES, type DatabaseActionStep, type DatabaseAutomation,
  type DatabaseCurrency, type DatabaseDate, type DatabaseDateFormat, type DatabaseDateRemind, type DatabaseDoc,
  type DatabaseFilter, type DatabaseGrouping, databaseId, type DatabaseLayout, type DatabaseOption, type DatabasePerson,
  type DatabaseProperty, type DatabaseRow, type DatabaseStarter, type DatabaseTemplate, type DatabaseTimeFormat,
  type DatabaseVerification, type DatabaseView, DATE_FORMATS, DATE_REMINDS, DEFAULT_LAYOUTS, type DeletedPropertyEntry,
  type DependenciesConfig, type FeedConfig, type FormConfig, type FormQuestion, type FormShowWhen, isComputed, LAYOUTS,
  type PageLayoutConfig, type PageLayoutSection, PROPERTY_TYPES, type PropertyType, rowTitle, STARTERS, type SubitemsConfig,
  TIME_FORMATS, TIMELINE_ZOOMS, type TimelineZoom,
} from "./database-types.ts";
export { emptyDatabase } from "./database-starters.ts";
export { isDatabaseDate, isSafeOpenTarget, MAX_VERIFICATION_DAYS } from "./database-validate-values.ts";
export { checkDatabaseView, FILTER_OPERATORS, type FilterOperator, RELATIVE_DATES } from "./database-validate-views.ts";
export { checkDatabase } from "./database-validate.ts";
export { databaseDocs, databaseText, uniqueLabel } from "./database-text.ts";
export {
  addPerson, addRow, addRows, archiveRows, deleteRows, editRow, removePerson, removeRow, uniquePropertyName, uniqueTemplateName,
  updateRows,
} from "./database-rows.ts";
export { addProperty, editProperty, purgeDeletedProperty, removeProperty, restoreProperty } from "./database-properties.ts";
export { addTemplate, addView, editTemplate, editView, removeTemplate, removeView } from "./database-views.ts";
export { verificationStatus, type VerificationStatus } from "./database-verification.ts";
export { subitemDescendants } from "./database-subitems.ts";
