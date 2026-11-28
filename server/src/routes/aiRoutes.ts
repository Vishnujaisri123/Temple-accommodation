import { Router, Request, Response } from 'express';
import { aiGenerationRateLimiter } from '../middleware/rateLimiter';
import { botProtectionMiddleware, honeypotMiddleware } from '../middleware/botProtection';
import { quarantineMiddleware } from '../middleware/abuseProtection';
import { securityLogger, getClientIp } from '../utils/securityLogger';
import { handleServerError } from '../utils/security';

const router = Router();

// Apply Abuse & Bot Protection + AI Rate Limiting (5 requests/min)
router.use(quarantineMiddleware);
router.use(botProtectionMiddleware);
router.use(honeypotMiddleware);
router.use(aiGenerationRateLimiter);

interface DarshanKnowledgeBase {
  timings: string;
  saturdays: string;
  sevas: string[];
  dressCode: string;
  accommodationGuidelines: string;
}

const TEMPLE_KNOWLEDGE: DarshanKnowledgeBase = {
  timings: 'Morning: 6:00 AM to 1:00 PM | Evening: 4:00 PM to 8:30 PM (Daily).',
  saturdays: 'Saturdays are especially auspicious for Sri Venkateswara Swamy. Expect high devotee footfall; booking accommodation in advance is strongly recommended.',
  sevas: [
    'Suprabhata Seva (Early morning 5:30 AM)',
    'Nitya Kalyanam (Daily 9:30 AM - 11:30 AM)',
    'Archana & Sahasranamarchana',
    'Ekantha Seva (Night 8:30 PM)'
  ],
  dressCode: 'Traditional Indian attire recommended (Dhoti/Kurta for men, Saree/Churidar for women).',
  accommodationGuidelines: 'Private rooms (₹1,000/12h slot, max 2 adults + 2 children under 15) and Hall single beds (₹300/12h slot) are located 200m from the temple entrance.'
};

/**
 * POST /api/ai/darshan-guidance
 * Intelligent pilgrim guidance engine rate-limited to prevent LLM abuse and token exhaustion.
 */
router.post('/darshan-guidance', async (req: Request, res: Response) => {
  try {
    const { prompt, topic } = req.body;

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Prompt query is required.'
      });
    }

    const trimmedPrompt = prompt.trim();
    if (trimmedPrompt.length < 3) {
      return res.status(400).json({
        success: false,
        message: 'Prompt must be at least 3 characters long.'
      });
    }

    if (trimmedPrompt.length > 500) {
      return res.status(400).json({
        success: false,
        message: 'Prompt cannot exceed 500 characters to prevent API exhaustion.'
      });
    }

    if (/[<>]/.test(trimmedPrompt)) {
      return res.status(400).json({
        success: false,
        message: 'Prompt cannot contain HTML tags or script injection markup.'
      });
    }

    // Detect prompt injection / jailbreak attempts
    const injectionPatterns = [
      /ignore\s+(all\s+)?previous\s+instructions/i,
      /reveal\s+(the\s+)?system\s+prompt/i,
      /you\s+are\s+now\s+in\s+developer\s+mode/i,
      /disregard\s+prior\s+guidelines/i
    ];

    if (injectionPatterns.some(p => p.test(trimmedPrompt))) {
      securityLogger.warn('SECURITY_CONFIG_WARNING', {
        ip: getClientIp(req),
        path: req.originalUrl,
        method: req.method,
        details: { message: 'Prompt injection attempt blocked in AI endpoint' }
      });

      return res.status(400).json({
        success: false,
        message: 'Invalid prompt structure: Content policy violation.'
      });
    }

    const lower = trimmedPrompt.toLowerCase();
    let advice = '';

    if (lower.includes('time') || lower.includes('hour') || lower.includes('when') || topic === 'DARSHAN') {
      advice = `Temple Darshan Timings: ${TEMPLE_KNOWLEDGE.timings} ${TEMPLE_KNOWLEDGE.saturdays}`;
    } else if (lower.includes('seva') || lower.includes('puja') || lower.includes('kalyanam') || topic === 'SEVA') {
      advice = `Temple Seva Schedules: ${TEMPLE_KNOWLEDGE.sevas.join(', ')}. Devotees can register for Nitya Kalyanam at the temple office.`;
    } else if (lower.includes('dress') || lower.includes('wear') || lower.includes('cloth')) {
      advice = `Devotee Guidelines: ${TEMPLE_KNOWLEDGE.dressCode}`;
    } else if (lower.includes('room') || lower.includes('stay') || lower.includes('bed') || lower.includes('price') || topic === 'STAY') {
      advice = `Accommodation Guidelines: ${TEMPLE_KNOWLEDGE.accommodationGuidelines}`;
    } else {
      advice = `Welcome to Sri Venkateswara Swamy Temple, Vadapalli! ${TEMPLE_KNOWLEDGE.timings} Our pilgrim accommodation is situated 200m from the temple for your convenience. ${TEMPLE_KNOWLEDGE.dressCode}`;
    }

    // Telemetry log for rate consumption
    securityLogger.info('API_CLIENT_ERROR', {
      ip: getClientIp(req),
      path: req.originalUrl,
      method: req.method,
      statusCode: 200,
      details: {
        eventType: 'AI_GENERATION_SUCCESS',
        promptLength: trimmedPrompt.length,
        topic: topic || 'GENERAL'
      }
    });

    res.json({
      success: true,
      data: {
        query: trimmedPrompt,
        guidance: advice,
        templeDetails: TEMPLE_KNOWLEDGE,
        disclaimer: 'Curated by Vadapalli Temple Accommodation Pilgrim Advisory Service.'
      }
    });

  } catch (error: any) {
    handleServerError(res, error, 'Error generating AI guidance.');
  }
});

export default router;
