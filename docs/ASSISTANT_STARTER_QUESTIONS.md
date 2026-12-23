# Research-informed assistant starters

The eight suggested questions on the empty chat screen are original wording
adapted from recurring themes in public personal-finance education and FAQ
pages, reviewed December 23, 2026. This is a curated topic selection, not a
measured Google search-volume or frequency ranking.

| Theme | Public source |
| --- | --- |
| Monthly income versus expenses, budgeting and spending review | [FTC Consumer.gov: Making a budget](https://consumer.gov/your-money/making-budget) |
| Spending categories, upcoming bills and purchase affordability | [CFPB Your Money, Your Goals toolkit](https://files.consumerfinance.gov/f/documents/cfpb_your-money-your-goals_financial-empowerment_toolkit.pdf#page=79) |
| Savings targets and emergency preparedness | [CFPB: Building an emergency fund](https://www.consumerfinance.gov/an-essential-guide-to-building-an-emergency-fund/) |
| Paycheck planning and spending habits | [University of Missouri Office for Financial Success: Budgeting](https://financialsuccess.missouri.edu/financial-success-resources/resources/budget/) |
| Spending reviews, habit improvement and financial-goal progress | [SoFi: Budgeting questions](https://www.sofi.com/learn/content/budgeting-questions/) |

The interface groups two prompts each into Cash flow, Spending, Savings goals,
and Money decisions. Example dollar amounts in the questions are hypothetical
inputs, never seeded transaction records. Prompts are not sourced from private
search histories. They do not require a live search or send browsing data
to the API.

Each prompt works without the external model. The 30-day outlook uses recorded
scheduled transactions and recurring occurrences, counts exact potential
duplicates once and reports overdue exclusions. It does not forecast
unrecorded spending. The paycheck scenario requests frequency, first date,
deadline and savings scope rather than inferring them. The affordability
scenario checks potential remaining funds, not whether the purchase is safe
or affordable in a complete financial sense. Monthly comparisons distinguish
month-to-date from a complete prior month.

If a user has opted into the model, verified starter answers are preserved
and Luna may explain the implications. It cannot replace calculations.
No new database schema, API permission, recurring API charge, or automatic
financial record is introduced. Tests cover the click-through and local routing
of each shipped starter prompt.
