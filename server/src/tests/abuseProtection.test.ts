import {
  loginRateLimiter,
  accountCreationRateLimiter,
  aiGenerationRateLimiter,
  bookingCreationRateLimiter,
  scrapingProtectionRateLimiter
} from '../middleware/rateLimiter';
import { botProtectionMiddleware, honeypotMiddleware } from '../middleware/botProtection';
import {
  quarantineMiddleware,
  recordAbuseInfraction,
  isIpQuarantined,
  clearAbuseStore
} from '../middleware/abuseProtection';
import { antiScrapingMiddleware, clearScrapingStore } from '../middleware/antiScrapingMiddleware';

async function runAbuseProtectionTests() {
  console.log('🛡️ [Vadapalli Security] Starting Abuse Protection & Anti-Bot Tests...\n');
  let passedCount = 0;
  let failedCount = 0;

  function assert(condition: boolean, message: string) {
    if (condition) {
      console.log(`  ✅ PASS: ${message}`);
      passedCount++;
    } else {
      console.error(`  ❌ FAIL: ${message}`);
      failedCount++;
    }
  }

  const createMockResponse = () => {
    const res: any = {
      headers: {} as Record<string, any>,
      statusCode: 200,
      body: null as any,
      setHeader(key: string, value: any) {
        this.headers[key.toLowerCase()] = value;
      },
      getHeader(key: string) {
        return this.headers[key.toLowerCase()];
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(data: any) {
        this.body = data;
        return this;
      }
    };
    return res;
  };

  try {
    // ----------------------------------------------------
    // Scenario 1: Login Rate Limiting (Max 5 attempts / 15m)
    // ----------------------------------------------------
    console.log('--- Scenario 1: Login Attempt Rate Limiting ---');
    const loginIp = '198.51.100.11';
    let blockedOnLogin = false;

    for (let i = 1; i <= 6; i++) {
      const req: any = {
        headers: { 'x-forwarded-for': loginIp, 'user-agent': 'Mozilla/5.0 Chrome/120.0' },
        path: '/api/admin/login',
        method: 'POST'
      };
      const res = createMockResponse();
      let nextCalled = false;

      loginRateLimiter(req, res, () => { nextCalled = true; });

      if (i <= 5) {
        assert(nextCalled, `Login attempt ${i}/5 is permitted`);
      } else {
        blockedOnLogin = !nextCalled && res.statusCode === 429;
        assert(blockedOnLogin, '6th login attempt within 15 minutes is strictly blocked (HTTP 429)');
        assert(res.getHeader('Retry-After') > 0, 'Retry-After header is present on rate-limited login response');
      }
    }

    // ----------------------------------------------------
    // Scenario 2: Account Creation Rate Limiting (Max 3 / 1h)
    // ----------------------------------------------------
    console.log('\n--- Scenario 2: Account Creation Rate Limiting ---');
    const registerIp = '198.51.100.22';
    let blockedOnRegister = false;

    for (let i = 1; i <= 4; i++) {
      const req: any = {
        headers: { 'x-forwarded-for': registerIp, 'user-agent': 'Mozilla/5.0 Chrome/120.0' },
        path: '/api/admin/register',
        method: 'POST'
      };
      const res = createMockResponse();
      let nextCalled = false;

      accountCreationRateLimiter(req, res, () => { nextCalled = true; });

      if (i <= 3) {
        assert(nextCalled, `Account creation attempt ${i}/3 is permitted`);
      } else {
        blockedOnRegister = !nextCalled && res.statusCode === 429;
        assert(blockedOnRegister, '4th registration attempt within 1 hour is strictly blocked (HTTP 429)');
      }
    }

    // ----------------------------------------------------
    // Scenario 3: AI Generation Request Rate Limiting (Max 5 / 1m)
    // ----------------------------------------------------
    console.log('\n--- Scenario 3: AI Generation Rate Limiting ---');
    const aiIp = '198.51.100.33';
    let blockedOnAi = false;

    for (let i = 1; i <= 6; i++) {
      const req: any = {
        headers: { 'x-forwarded-for': aiIp, 'user-agent': 'Mozilla/5.0 Chrome/120.0' },
        path: '/api/ai/darshan-guidance',
        method: 'POST'
      };
      const res = createMockResponse();
      let nextCalled = false;

      aiGenerationRateLimiter(req, res, () => { nextCalled = true; });

      if (i <= 5) {
        assert(nextCalled, `AI generation prompt ${i}/5 is permitted`);
      } else {
        blockedOnAi = !nextCalled && res.statusCode === 429;
        assert(blockedOnAi, '6th AI prompt within 1 minute is strictly throttled (HTTP 429)');
      }
    }

    // ----------------------------------------------------
    // Scenario 4: Booking Creation Rate Limiting (Max 5 / 15m)
    // ----------------------------------------------------
    console.log('\n--- Scenario 4: Booking Creation Rate Limiting ---');
    const bookIp = '198.51.100.44';
    let blockedOnBooking = false;

    for (let i = 1; i <= 6; i++) {
      const req: any = {
        headers: { 'x-forwarded-for': bookIp, 'user-agent': 'Mozilla/5.0 Chrome/120.0' },
        path: '/api/bookings',
        method: 'POST'
      };
      const res = createMockResponse();
      let nextCalled = false;

      bookingCreationRateLimiter(req, res, () => { nextCalled = true; });

      if (i <= 5) {
        assert(nextCalled, `Booking creation attempt ${i}/5 is permitted`);
      } else {
        blockedOnBooking = !nextCalled && res.statusCode === 429;
        assert(blockedOnBooking, '6th booking reservation attempt within 15 minutes is blocked (HTTP 429)');
      }
    }

    // ----------------------------------------------------
    // Scenario 5: Scraping Protection Rate Limiting (Max 30 / 1m)
    // ----------------------------------------------------
    console.log('\n--- Scenario 5: Data Scraping Query Rate Limiting ---');
    const scrapeIp = '198.51.100.55';
    let blockedOnScrape = false;

    for (let i = 1; i <= 31; i++) {
      const req: any = {
        headers: { 'x-forwarded-for': scrapeIp, 'user-agent': 'Mozilla/5.0 Chrome/120.0' },
        path: '/api/bookings/availability',
        method: 'GET'
      };
      const res = createMockResponse();
      let nextCalled = false;

      scrapingProtectionRateLimiter(req, res, () => { nextCalled = true; });

      if (i <= 30) {
        if (i === 1 || i === 30) {
          assert(nextCalled, `Availability query ${i}/30 permitted`);
        }
      } else {
        blockedOnScrape = !nextCalled && res.statusCode === 429;
        assert(blockedOnScrape, '31st availability lookup within 1 minute is throttled (HTTP 429)');
      }
    }

    // ----------------------------------------------------
    // Scenario 6: Malicious Bot User-Agent Detection
    // ----------------------------------------------------
    console.log('\n--- Scenario 6: Automated Bot User-Agent Blocking ---');
    const badAgents = [
      'python-requests/2.28.1',
      'Scrapy/2.8.0 (+https://scrapy.org)',
      'curl/7.88.1',
      'Wget/1.21.3',
      'sqlmap/1.7.2#stable',
      'Mozilla/5.0 HeadlessChrome/118.0.5993.88'
    ];

    for (const badAgent of badAgents) {
      const req: any = {
        headers: { 'x-forwarded-for': '198.51.100.66', 'user-agent': badAgent },
        path: '/api/bookings',
        method: 'POST'
      };
      const res = createMockResponse();
      let nextCalled = false;

      botProtectionMiddleware(req, res, () => { nextCalled = true; });
      assert(!nextCalled && res.statusCode === 403, `Blocks automated tool user-agent: ${badAgent.split('/')[0]}`);
    }

    // Legitimate browser User-Agent
    const goodReq: any = {
      headers: {
        'x-forwarded-for': '198.51.100.77',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      path: '/api/bookings',
      method: 'POST'
    };
    const goodRes = createMockResponse();
    let goodNextCalled = false;

    botProtectionMiddleware(goodReq, goodRes, () => { goodNextCalled = true; });
    assert(goodNextCalled, 'Allows standard legitimate browser User-Agent');

    // ----------------------------------------------------
    // Scenario 7: Missing / Short User-Agent Blocking on Mutations
    // ----------------------------------------------------
    console.log('\n--- Scenario 7: Missing User-Agent Defense ---');
    const emptyUaReq: any = {
      headers: { 'x-forwarded-for': '198.51.100.88' },
      path: '/api/bookings',
      method: 'POST'
    };
    const emptyUaRes = createMockResponse();
    let emptyNextCalled = false;

    botProtectionMiddleware(emptyUaReq, emptyUaRes, () => { emptyNextCalled = true; });
    assert(!emptyNextCalled && emptyUaRes.statusCode === 403, 'Rejects POST request with missing User-Agent');

    // ----------------------------------------------------
    // Scenario 8: Honeypot Trap Detection
    // ----------------------------------------------------
    console.log('\n--- Scenario 8: Invisible Honeypot Trap ---');

    // Bot fills hidden honeypot field
    const botReq: any = {
      headers: { 'x-forwarded-for': '198.51.100.99', 'user-agent': 'Mozilla/5.0' },
      body: {
        customerName: 'Spam Bot',
        phone: '9876543210',
        website_hp: 'http://malicious-spam-url.com' // Trapped!
      }
    };
    const botRes = createMockResponse();
    let botNextCalled = false;

    honeypotMiddleware(botReq, botRes, () => { botNextCalled = true; });
    assert(!botNextCalled && botRes.statusCode === 400, 'Immediately blocks request when invisible honeypot field is filled');
    assert(botRes.body.message.includes('Bot submission detected'), 'Response confirms bot submission detection');

    // Human leaves honeypot blank
    const humanReq: any = {
      headers: { 'x-forwarded-for': '198.51.100.100', 'user-agent': 'Mozilla/5.0' },
      body: {
        customerName: 'Genuine Devotee',
        phone: '9876543210',
        website_hp: '' // Left blank as intended
      }
    };
    const humanRes = createMockResponse();
    let humanNextCalled = false;

    honeypotMiddleware(humanReq, humanRes, () => { humanNextCalled = true; });
    assert(humanNextCalled, 'Permits legitimate request with clean/empty honeypot');

    // ----------------------------------------------------
    // Scenario 9: Sequential ID Scraping Detection
    // ----------------------------------------------------
    console.log('\n--- Scenario 9: Sequential ID Scraping Prevention ---');
    clearScrapingStore();
    const scraperIp = '198.51.100.101';
    let scraperBlocked = false;

    for (let i = 1; i <= 10; i++) {
      const seqReq: any = {
        headers: { 'x-forwarded-for': scraperIp, 'user-agent': 'Mozilla/5.0' },
        params: { bookingId: `VAD-2026-${String(i).padStart(5, '0')}` },
        query: {},
        cookies: {}
      };
      const seqRes = createMockResponse();
      let seqNext = false;

      await antiScrapingMiddleware(seqReq, seqRes, () => { seqNext = true; });

      if (i > 8) {
        scraperBlocked = !seqNext && seqRes.statusCode === 429;
      }
    }

    assert(scraperBlocked, 'Blocks automated script sequentially querying multiple booking IDs (HTTP 429)');
    clearScrapingStore();

    // ----------------------------------------------------
    // Scenario 10: Dynamic IP Quarantine / Abuse Ban
    // ----------------------------------------------------
    console.log('\n--- Scenario 10: Dynamic IP Quarantine System ---');
    clearAbuseStore();
    const abusiveIp = '198.51.100.200';

    assert(!isIpQuarantined(abusiveIp), 'New IP starts unquarantined');

    // Infraction 1 (+1 pt)
    recordAbuseInfraction(abusiveIp, 'Minor rate limit infraction', 1);
    assert(!isIpQuarantined(abusiveIp), 'Remains unquarantined below 3 points');

    // Infraction 2 (+2 pts -> total 3 pts -> QUARANTINE!)
    recordAbuseInfraction(abusiveIp, 'Severe bot scraping behavior', 2);
    assert(isIpQuarantined(abusiveIp), 'IP is automatically quarantined upon reaching 3 infraction points');

    // Verify quarantineMiddleware blocks all subsequent requests from this IP
    const blockedReq: any = {
      headers: { 'x-forwarded-for': abusiveIp, 'user-agent': 'Mozilla/5.0' }
    };
    const blockedRes = createMockResponse();
    let blockedNext = false;

    quarantineMiddleware(blockedReq, blockedRes, () => { blockedNext = true; });
    assert(!blockedNext && blockedRes.statusCode === 403, 'Quarantine middleware strictly drops traffic from banned IP (HTTP 403)');
    assert(blockedRes.getHeader('Retry-After') > 0, 'Banned IP receives Retry-After countdown header');

    clearAbuseStore();

    // ----------------------------------------------------
    // Scenario 11: PhonePe Server Webhook Exemption
    // ----------------------------------------------------
    console.log('\n--- Scenario 11: Payment Gateway Webhook Exemption ---');
    const webhookReq: any = {
      headers: { 'x-forwarded-for': '198.51.100.210', 'user-agent': 'python-requests/2.25' }, // Server-to-server UA
      path: '/api/payments/callback',
      method: 'POST'
    };
    const webhookRes = createMockResponse();
    let webhookNext = false;

    botProtectionMiddleware(webhookReq, webhookRes, () => { webhookNext = true; });
    assert(webhookNext, 'Legitimate payment gateway callback path (/api/payments/callback) bypasses bot UA filter');

    console.log('\n======================================================');
    console.log(`ABUSE PROTECTION TEST SUMMARY: ${passedCount} Passed, ${failedCount} Failed`);
    console.log('======================================================\n');

    if (failedCount > 0) {
      process.exit(1);
    }
  } catch (error) {
    console.error('Test execution error:', error);
    process.exit(1);
  }
}

runAbuseProtectionTests();
