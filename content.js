/**
 * Content script — Facebook Data Scraper
 *
 * Designed for facebook.com/search/pages/ results.
 * 
 * LIST MODE: Scroll search results, find business cards, collect names + profile URLs
 * ENRICH MODE: Navigate to a profile's About page, extract email/phone/website/address
 */

(() => {
  let isRunning  = false;
  let shouldStop = false;

  function sleep(ms) {
    return new Promise(res => setTimeout(res, ms));
  }

  function extractEmails(text) {
    const raw = text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g) || [];
    return [...new Set(raw)].filter(e =>
      !e.includes('facebook.com') &&
      !e.includes('sentry') &&
      !/\.(png|jpg|gif|svg|webp)$/i.test(e)
    );
  }

  function extractPhones(text) {
    const raw = text.match(/(?:\+?1[\s.\-]?)?\(?\d{3}\)?[\s.\-]?\d{3}[\s.\-]?\d{4}/g) || [];
    return [...new Set(raw)];
  }

  // ---- LIST MODE ----
  // On the Facebook Pages search results page, each business result card contains:
  //   - A link with the business name as its text
  //   - Below it: category, address, followers
  //   - A "Follow" button
  //
  // We locate result cards by finding all links whose href is a simple FB page slug,
  // but ONLY within the main scrollable results area (not the sidebar navigation).

  async function scrapeList(maxResults, delayMin, delayMax) {
    const seen    = new Set();
    const results = [];
    let noNewCount = 0;
    const MAX_STALE = 8;

    // Sidebar text to exclude — these are navigation items, not results
    const SIDEBAR_TEXT = [
      'all', 'people', 'reels', 'marketplace', 'pages', 'location',
      'category', 'groups', 'events', 'posts', 'photos', 'videos',
      'places', 'apps', 'links',
    ];

    while (isRunning && !shouldStop && results.length < maxResults) {
      // Find all anchor tags on the page
      const anchors = document.querySelectorAll('a[href]');
      const prevCount = results.length;

      for (const a of anchors) {
        if (results.length >= maxResults) break;

        // 1. VALIDATE CONTAINER: Only scrape links inside a search result card
        const card = a.closest('div[role="article"]') || a.closest('div[data-visualcompletion="ignore-dynamic-item"]');
        if (!card) continue;

        const href = a.href || '';
        let url;
        try {
          url = new URL(href, window.location.href);
        } catch (_) {
          continue;
        }
        const host = url.hostname.toLowerCase();
        if (!host.includes('facebook.com') && !host.endsWith('fb.com')) continue;

        // Get the inner text of the specific link
        // Facebook search result titles are usually the ONLY link with a specific font weight/size
        let name = '';
        
        // Target the specific span that Facebook uses for the Page Title in search
        const titleSpan = a.querySelector('span[dir="auto"]');
        if (titleSpan) {
            name = titleSpan.innerText.trim();
        } else {
            name = a.innerText.trim();
        }

        // 2. CLEANUP: If the name is still empty or belongs to a button (like "Follow"), skip
        if (!name || name.length < 2) continue;
        
        // 3. FINAL VALIDATION: Business Page Titles in search results are never just "Chats" 
        // because "Chats" is a label for a generic navigation button outside the result card.
        // We ensure the link we found is actually the primary heading of the card.
        const h3 = card.querySelector('h3');
        if (h3 && !h3.contains(a)) {
            // If the card has a heading (H3) and this link isn't in it, 
            // it's likely a secondary link (like an address or category)
            continue;
        }

        let path = '';
        try {
          const u = new URL(href);
          // Strip query params and trailing slash
          path = u.pathname.replace(/\/$/, '');
        } catch (_) { continue; }

        const segments = path.split('/').filter(Boolean);

        // Must be exactly 1 path segment (e.g. /PerkinsRestaurant)
        // Skip anything with multiple segments like /search/pages/
        if (segments.length !== 1) continue;

        const slug = segments[0];

        // Skip known non-business slugs
        const SKIP_SLUGS = [
          'search', 'watch', 'marketplace', 'gaming', 'groups',
          'events', 'pages', 'bookmarks', 'friends', 'notifications',
          'messages', 'settings', 'help', 'login', 'policies',
          'fundraisers', 'stories', 'reels', 'feed', 'home', 'me',
          'ads', 'explore', 'saved', 'weather', 'news', 'offers',
          'notifications_tab',
        ];
        if (SKIP_SLUGS.includes(slug.toLowerCase())) continue;

        // Skip if already seen
        if (seen.has(slug.toLowerCase())) continue;

        // Get the link text — this should be the business name
        // On Facebook search, the Page Name is usually in a span with dir="auto"
        // We already have 'name' from the validation logic above
        
        const lowerName = name.toLowerCase();
        // KILL LIST: Immediately skip if it matches these names
        if (lowerName === 'chats' || 
            lowerName.includes('notifications') || 
            lowerName === 'follow' ||
            lowerName === 'home' ||
            lowerName === 'groups' ||
            lowerName === 'see more') {
            continue;
        }

        // Skip sidebar navigation items
        if (SIDEBAR_TEXT.includes(lowerName)) continue;

        // Skip very short names or generic text
        if (!name || name.length < 2) continue;
        if (lowerName === 'facebook' || lowerName === 'follow' || lowerName === 'notifications' || lowerName === 'home' || lowerName === 'groups') continue;
        if (lowerName === 'see more' || lowerName === 'see all' || lowerName === 'log in' || lowerName === 'sign up') continue;

        // The business name link in search results is typically inside a card structure.
        // Verify this looks like a real result: the parent should have address/follower text nearby
        const parentBlock = a.closest('div[role="article"]') || a.closest('div[data-visualcompletion]');
        
        // If we can't find a specific card container, fall back to a generic div but be stricter
        const context = parentBlock || a.parentElement;
        if (!context) continue;

        const contextText = context.innerText || '';
        if (contextText.trim().length < 10) continue;

        // Verify the name isn't just a navigation item disguised as a link
        if (name.length > 100) continue; // Too long — probably paragraph text

        // The card and slug checks above are usually enough; avoid discarding
        // valid results just because Facebook omits follower/review text on some cards.
        seen.add(slug.toLowerCase());
        results.push({
          name,
          url: 'https://www.facebook.com/' + slug,
          emails: [],
          phones: [],
          website: '',
          address: '',
          description: '',
          post1: '',
          post2: '',
        });
      }

      // Send progress
      chrome.runtime.sendMessage({
        type: 'SCRAPE_PROGRESS',
        phase: 'scrolling',
        count: results.length,
      });

      if (results.length >= maxResults) break;

      // SCROLL: Just scroll the window down
      window.scrollBy(0, 1000);

      // WAIT: Faster scrolling delays
      const waitMs = 300 + Math.random() * 400;
      await sleep(waitMs);

      // STALE CHECK: If no new results found after scrolling, count stale scrolls
      const pageText = document.body.innerText.toLowerCase();
      const endReached = pageText.includes('end of results') || 
                         pageText.includes('no more results') || 
                         pageText.includes('see more results');

      if (results.length === prevCount) {
        noNewCount++;
        if (noNewCount >= MAX_STALE || endReached) {
          // Try one more big scroll in case it's a false positive
          if (!endReached) {
            window.scrollTo(0, document.body.scrollHeight);
            await sleep(3000);
          } else {
             break; // Stop immediately if text found
          }
          
          // Re-check after big scroll
          const finalAnchors = document.querySelectorAll('a[href]');
          let foundNew = false;
          for (const a of finalAnchors) {
            try {
              const u = new URL(a.href);
              const seg = u.pathname.replace(/\/$/, '').split('/').filter(Boolean);
              if (seg.length === 1 && !seen.has(seg[0].toLowerCase())) {
                foundNew = true;
                break;
              }
            } catch (_) {}
          }
          if (!foundNew) break;
          noNewCount = 0; 
        }
      } else {
        noNewCount = 0;
      }
    }

    return results;
  }

  // ---- ENRICH MODE ----
  // Runs on a business page's /about section
  // Extracts: name, email, phone, website, address, description, posts

  function enrichCurrentPage() {
    const text = document.body.innerText;

    // Business name — multiple fallbacks
    let name = '';
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle && ogTitle.content) {
      name = ogTitle.content.replace(/\s*[\|\-–].*Facebook.*$/i, '').trim();
    }
    if (!name || name.toLowerCase() === 'facebook') {
      const h1 = document.querySelector('h1');
      if (h1) name = h1.textContent.trim();
    }
    if (!name || name.toLowerCase() === 'facebook') {
      name = document.title.split(/[\|\-–]/)[0].replace(/facebook/i, '').trim();
    }

    // Emails and phones from full page text
    const emails = extractEmails(text);
    const phones = extractPhones(text);

    // Website extraction
    // Facebook wraps ALL external links via l.facebook.com/l.php?u=ACTUAL_URL
    // We must decode the 'u' parameter to get the real business website.
    let website = '';
    const SOCIAL_SKIP = [
      'facebook.com', 'fb.com', 'instagram.com', 'twitter.com',
      'youtube.com', 'tiktok.com', 'linkedin.com', 'bing.com',
      'google.com', 'apple.com', 'yelp.com', 'tripadvisor.com',
      'doordash.com', 'ubereats.com', 'grubhub.com', 'postmates.com',
      'foursquare.com', 'waze.com', 'yahoo.com', 'messenger.com',
      'whatsapp.com', 'slack.com', 't.me'
    ];

    for (const link of document.querySelectorAll('a[href]')) {
      let href = link.href || '';
      if (!href.startsWith('http')) continue;

      // Decode Facebook redirect links (l.facebook.com/l.php?u=...)
      if (href.includes('l.facebook.com/l.php') || href.includes('lm.facebook.com/l.php')) {
        try {
          const redirectUrl = new URL(href);
          const decoded = decodeURIComponent(redirectUrl.searchParams.get('u') || '');
          if (decoded.startsWith('http')) href = decoded;
        } catch (_) {}
      }

      if (!href.startsWith('http')) continue;
      if (SOCIAL_SKIP.some(d => href.includes(d))) continue;

      try {
        const u = new URL(href);
        if (u.hostname && u.hostname.includes('.')) {
          website = u.origin + u.pathname.replace(/\/$/, '');
          break;
        }
      } catch (_) {}
    }

    // Fallback: look for raw URLs in the page text (e.g. shown in the Intro section)
    if (!website) {
      const urlMatch = text.match(/https?:\/\/(?!www\.facebook\.com|l\.facebook)[\w\-]+(\.[\w]{2,})+(\/[^\s]*)*/i);
      if (urlMatch) website = urlMatch[0].trim();
    }

    // Description
    let description = '';
    const metaDesc = document.querySelector('meta[name="description"]');
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (metaDesc && metaDesc.content) description = metaDesc.content.trim();
    else if (ogDesc && ogDesc.content) description = ogDesc.content.trim();

    // Posts — Prioritize Featured/Pinned posts
    const posts = [];
    const articles = Array.from(document.querySelectorAll('div[role="article"]'));
    
    // First, find pinned/featured posts
    articles.forEach(el => {
      const isFeatured = el.innerText.toLowerCase().includes('featured') || 
                         el.innerText.toLowerCase().includes('pinned');
      if (isFeatured) {
        // Find the caption/message container specifically
        const msg = el.querySelector('[data-ad-comet-preview="post_message"]') || el;
        const cleanText = msg.innerText.substring(0, 350).replace(/\s+/g, ' ').trim();
        if (cleanText.length > 20) posts.push(cleanText);
      }
    });

    // Then, find latest posts until we have 2
    articles.forEach(el => {
      if (posts.length >= 2) return;
      const msg = el.querySelector('[data-ad-comet-preview="post_message"]') || el;
      const cleanText = msg.innerText.substring(0, 350).replace(/\s+/g, ' ').trim();
      
      if (cleanText.length > 20 && !posts.includes(cleanText)) {
        posts.push(cleanText);
      }
    });

    return {
      name,
      emails,
      phones,
      website,
      description: description.substring(0, 400),
      post1: posts[0] || '',
      post2: posts[1] || '',
      url: window.location.href,
      scrapedAt: new Date().toISOString(),
    };
  }

  // ---- Message listener ----

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'START_SCRAPE') {
      if (isRunning) { sendResponse({ status: 'already_running' }); return; }
      isRunning  = true;
      shouldStop = false;

      (async () => {
        try {
          const results = await scrapeList(
            msg.maxResults || 100,
            msg.delayMin   || 1500,
            msg.delayMax   || 2500
          );
          chrome.runtime.sendMessage({ type: 'LIST_COMPLETE', data: results });
        } catch (err) {
          chrome.runtime.sendMessage({ type: 'SCRAPE_ERROR', error: err.message });
        } finally {
          isRunning = false;
        }
      })();

      sendResponse({ status: 'started' });
      return true;
    }

    if (msg.type === 'ENRICH_PAGE') {
      // Very long wait to ensure FB dynamic content is fully loaded
      sleep(msg.waitMs || 3500).then(() => {
        sendResponse({ data: enrichCurrentPage() });
      });
      return true;
    }

    if (msg.type === 'STOP_SCRAPE') {
      shouldStop = true;
      isRunning  = false;
      sendResponse({ status: 'stopped' });
    }
  });
})();
