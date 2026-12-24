import { Router } from 'express';
import {
  chatWithAi,
  speakAiText,
  getChatModels,
  resetModelCooldowns,
  getLiveVoiceCapabilities,
  issueLiveVoiceTicketHandler,
  streamLiveVoiceTurnHandler,
  getSyncedSpexConversations,
  upsertSyncedSpexConversation,
  deleteSyncedSpexConversation,
} from '../controllers/ChatController.js';
import { approveAiActions, simulateAiActions } from '../controllers/AiActionController.js';
import { requireAuth, requireFeature } from '../../src/middleware/auth.js';

const router = Router();

router.post('/', requireAuth, requireFeature('ai.basic'), chatWithAi as any);
router.get('/models', requireAuth, getChatModels as any);
router.post('/reset-cooldown', requireAuth, resetModelCooldowns as any);
router.post('/actions', requireAuth, requireFeature('ai.basic'), approveAiActions as any);
router.post('/simulate-actions', requireAuth, requireFeature('ai.basic'), simulateAiActions as any);
router.post('/tts', requireAuth, requireFeature('ai.basic'), speakAiText as any);
router.get('/live-capabilities', requireAuth, requireFeature('ai.basic'), getLiveVoiceCapabilities as any);
router.post('/live-ticket', requireAuth, requireFeature('ai.basic'), issueLiveVoiceTicketHandler as any);
router.post('/live-turn', requireAuth, requireFeature('ai.basic'), streamLiveVoiceTurnHandler as any);
router.get('/conversations', requireAuth, requireFeature('ai.basic'), getSyncedSpexConversations as any);
router.put('/conversations/:conversationId', requireAuth, requireFeature('ai.basic'), upsertSyncedSpexConversation as any);
router.delete('/conversations/:conversationId', requireAuth, requireFeature('ai.basic'), deleteSyncedSpexConversation as any);

export default router;
