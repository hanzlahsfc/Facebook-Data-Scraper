# Facebook Data Scraper

A Chrome extension that extracts business contact data from Facebook Pages search results. Supports listing page links and enriched mode (visiting each page's About section to extract email, phone, and website).

## Features

- **List Mode** — Scrolls through Facebook Search → Pages results and collects business names and profile URLs
- **Enriched Mode** — Visits each page's About section, extracts email addresses, phone numbers, and website links
- **Filtering** — Optionally require leads to have email, phone, or website before keeping them
- **Export** — Download results as CSV or JSON, or copy to clipboard
- **Configurable** — Adjust max results (up to 500) and scroll speed

## Installation

1. Download or clone this repository
2. Open Chrome and navigate to `chrome://extensions`
3. Enable **Developer mode** (toggle in top-right)
4. Click **Load unpacked**
5. Select the `Facebook_Data_Scraper` folder

## Usage

1. Go to [Facebook Search → Pages](https://www.facebook.com/search/pages/?q=)
2. Enter your search query (e.g., "pizza columbus ohio")
3. Click the extension icon in the toolbar
4. Configure settings:
   - **Max results** — how many leads to collect
   - **Enriched mode** — enable to visit each page and extract contact info
   - **Required fields** — only keep leads matching selected criteria
   - **Scroll speed** — delay between scrolls (ms)
5. Click **Start Scraping**
6. Let it run — progress is shown in the popup
7. Export results as CSV or JSON

## How It Works

| Mode | Behavior |
|---|---|
| **List** | Scrolls the search results page, collects profile URLs and display names |
| **Enriched** | Navigates to each profile's About page, runs extraction logic, returns to search results |

### Data Extracted

- **Business name** — from og:title meta tag or page heading
- **Email** — regex extraction from page text
- **Phone** — US phone number regex extraction
- **Website** — from anchor links (excludes Facebook, Instagram, delivery platforms)
- **Description** — page description meta tag
- **Latest posts** — recent visible post text

## Tech Stack

- Chrome Extension Manifest V3
- Vanilla JavaScript (no frameworks)
- CSS with dark/light support

## License

MIT
