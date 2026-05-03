/**
 * Kyte plan feature gates.
 *
 * Maps feature keys to the minimum plan required to access them.
 * Free-tier features are omitted — no gate needed.
 * User quantity limits (multiuser seats) are not included — those are in-app limits, not Kai routing concerns.
 *
 * Source: docs/architecture/kyte_plan_features.csv
 */

export type KytePlan = 'free' | 'pro' | 'grow' | 'prime';

export const KYTE_FEATURE_MIN_PLAN: Record<string, KytePlan> = {
  // Product management
  multiple_product_photos: 'pro',
  inventory_control: 'pro',
  export_products: 'pro',
  automatic_product_import: 'grow',
  bulk_product_update: 'grow',
  product_variations: 'pro',
  ai_product_description: 'grow',

  // Online catalog
  online_catalog_orders: 'pro',
  online_payment: 'pro',
  delivery_options: 'pro',
  send_order_to_whatsapp: 'pro',

  // POS (Point of Sale)
  desktop_pos: 'grow',
  print_receipt: 'pro',
  customize_receipt: 'pro',

  // Credit (Fiado)
  customer_credit: 'pro',
  automatic_collection_reminder: 'grow',
  receivables_schedule: 'grow',

  // Order management
  open_orders_management: 'pro',

  // Finance & performance
  export_sales: 'pro',

  // Integrations
  instagram_facebook_integration: 'pro',
  google_shopping_integration: 'pro',
  fbe_food_integration: 'pro',
  facebook_pixel_integration: 'pro',

  // Customer management
  customer_account_management: 'pro',

  // Financial management
  supplier_management: 'grow',
  recurring_expenses: 'grow',
  cash_flow_management: 'pro',
};

/**
 * Plan hierarchy for comparison.
 */
export const PLAN_ORDER: KytePlan[] = ['free', 'pro', 'grow', 'prime'];

/**
 * Returns true if the given plan meets or exceeds the required plan.
 */
export function planMeetsRequirement(currentPlan: KytePlan, requiredPlan: KytePlan): boolean {
  return PLAN_ORDER.indexOf(currentPlan) >= PLAN_ORDER.indexOf(requiredPlan);
}
