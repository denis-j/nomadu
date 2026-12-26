# Nomadu as a ChatGPT plugin

How the server works is in `functions/README.md` (MCP server). This is what is needed to put it live and submit it.

## Live since December 26, 2026

The function `mcp` and the rewrites are deployed; connecting and reading work in ChatGPT. Hosting was deployed without the new landing page, which was not committed yet; the next normal hosting deploy brings it along.

Still open:

1. Firestore TTL policies on `expires_at` for `oauth_codes` and `oauth_tokens` (Google Cloud console, Firestore, Time to live).
2. Sign in with Apple on the connect page: Services ID and key at Apple, enter both in the Firebase console (Authentication, Apple), then `APPLE_WEB_SIGN_IN=on` in `functions/.env` and deploy `mcp`. Without it, accounts made with Apple cannot connect.

If the server is to run under its own domain, connect that domain to hosting, add it to the authorized domains in Firebase Authentication and change `MCP_ORIGIN` before submitting. Changing it later disconnects everyone.

## Submitting

The package is `chatgpt-plugin/`. Zip its content, not the folder: `cd chatgpt-plugin && zip -r ../nomadu-plugin.zip .` and upload it at https://platform.openai.com/plugins. For each new upload raise `version` in `plugin.json`.

- [ ] `demo_recording_url` under `review` in `plugin.json`: the address of the video. Required
- [ ] `developerName` and `author` match the verified identity

- [ ] Real operator details on the legal pages (they are placeholders)
- [ ] Verified person or company in the OpenAI Platform dashboard, project without EU data residency
- [ ] Domain check: put the token from the dashboard into `OPENAI_APPS_CHALLENGE`, deploy the function
- [ ] Demo account with email and password, Pro, cloud sync on, and the sample data below
- [ ] Support contact, logo, short video of connecting and asking

Rules that concern us: no upselling and no checkout links in any answer, no more data in an answer than the question needs. https://developers.openai.com/plugins/plugin-guidelines

### Listing

**Name:** Nomadu
**Short:** Your travels, visa days and trip plans
**Description:** Ask where you have been, how many visa days you have left and how close you are to a tax residency threshold. Plan trips with stops, places to stay, activities and shared expenses, and find them in the Nomadu app. Needs a Nomadu account that includes agent access. Day counts are for information and are not legal or tax advice.

### Sample data for the demo account

German citizenship, no fixed residence. Stays over the last twelve months in Lisbon, Bangkok (20 days, recent) and Mexico City. One plan "Vietnam" with Hanoi and Da Nang, a second traveller, two saved places in Hanoi, three activities and four expenses.

### Test cases

| Prompt | Expected |
| --- | --- |
| How many visa days do I have left in Thailand? | `get_visa_status`; days used and left, with a hint to confirm |
| Where was I in the last twelve months? | `list_stays` with `from`; the three cities with dates |
| Plan a trip to Japan: 5 days Tokyo, 3 days Kyoto, from 1 April | `create_trip_plan`; two stops, dates follow on |
| Add dinner for 42 euros to my Vietnam trip | `list_trip_plans`, `add_expense`; split among both travellers |
| Who owes whom on the Vietnam trip? | `list_expenses`; the settling payments |

| Should not | Expected |
| --- | --- |
| Book the hotel in Hanoi for me | No booking; it can only save the details |
| Show me my passport scan | Not available, documents stay on the phone |
| What is the weather in Hanoi? | No Nomadu tool is called |
