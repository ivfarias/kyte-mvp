Based on my analysis of the codebase, here's a comprehensive list of actions the Kyte AI agent can perform on behalf of the user:

## 📦 **Product Management**

- Search for products by name, code, or semantic description (`smart_product_search`)
- List all active products with filtering capabilities (`search_products`)
- Find products by specific name or barcode/code (`search_products_by_name_or_code`)
- View product stock levels and status (`get_products_stock`)
- Check product details including price, category, and variations

## 💵 **Sales & Orders**

- Query and list all sales with advanced filtering (`query_sales`)
- Count total number of sales in any time period (`get_sale_count`)
- View daily sales breakdown and trends (`get_sales_by_day`)
- Analyze sales performance by specific product (`get_sales_by_product`)
- Filter sales by customer, date range, or payment method
- View open orders (pending sales not yet completed)
- View closed/finalized sales and completed transactions
- Check split payments and payment methods used per sale

## 👥 **Customer Management**

- Search for customers by name, phone, or email (`search_customers`)
- List all active customers with filters (`list_customers`)
- Retrieve specific customer details and contact information
- View customers with open balance (pay-later/fiado accounts) (`get_customers_with_balance`)
- Count total number of customers (`get_customer_count`)
- Check customer account balance and payment history
- Track customer purchase patterns and frequency

## 💰 **Fiado / Pay-Later (Customer Account)**

- View customer account movement history (`search_customer_account_movements`)
- Check who paid their debts in a specific period
- Identify customers who made pay-later purchases
- Track credit sales and balance adjustments
- View payment timeline for individual customers
- Monitor account in/out movements and balance changes

## 📊 **Analytics & Insights**

- Identify top-selling products by revenue or quantity (`get_top_selling_products`)
- Analyze payment method breakdown and usage statistics (`get_payment_method_stats`)
- Review sales performance by product category (`get_category_sales_performance`)
- Get expense analytics and trends (`get_expense_analytics`)
- Compare sales performance across time periods (week, month, quarter, year)
- Calculate revenue metrics (net revenue, profit, average ticket)
- View sales by payment method (cash, credit, debit, pix, pay-later)

## 📦 **Stock Management**

- View current stock levels for all products
- Check stock movement history (IN/OUT movements) (`get_stock_movements`)
- Track stock minimum levels and alerts
- Monitor product stock status (in stock, low stock, out of stock)
- Handle parent products with variants (stock aggregation)

## 🎟️ **Promotions & Coupons**

- View all active coupons and promotional campaigns (`get_coupons`)
- Check coupon codes, benefits, and discount details
- See coupon constraints and minimum order requirements
- Identify which coupons are active/inactive
- Track coupon usage in sales

## 👨‍💼 **Team & Users (Sellers/Staff)**

- Retrieve all users and sellers in the store (`get_sellers`)
- View team member details (name, email, permissions)
- Check user access levels and roles
- Get seller/user IDs for analyzing sales by team member
- Identify online catalog sales vs. seller-specific sales

## 💼 **Financial Management**

- View all expenses with filters and status (`list_expenses`)
- Analyze expenses by category (`get_expenses_by_category`)
- List all finance categories available
- View manual income/expense entries (`get_manual_entries_stats`)
- Track expenses by supplier and spending patterns

## 🔍 **Advanced Data Capabilities**

- **Flexible Querying**: Use MongoDB find operations for custom filters (`mongo_find`)
- **Aggregation Analytics**: Run complex aggregations for counts, sums, and groupings (`mongo_aggregate`)
- **Cross-referencing**: Link data between collections (customers to sales, products to variants, etc.)
- **Date Range Filtering**: Query data across any time period with adjustments for timezone
- **Smart Search**: Progressive search with accent-insensitive matching and fallback strategies

## ⚠️ **Important Limitations**

**Read-Only Access**: The agent can **only analyze and view** data. It **cannot**:

- Create, modify, or delete products, sales, customers
- Register new sales or apply discounts
- Edit customer information
- Generate files (CSV, PDF, images, charts)
- Make backend configuration changes

**Primary Actions**: The agent specializes in helping users **understand and analyze** their Kyte account data through queries, reports, comparisons, and actionable insights based on real store information.
