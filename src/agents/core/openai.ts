import OpenAI from 'openai';
import { observeOpenAI } from '@langfuse/openai';
import { config } from '../../shared/config/config.js';

const baseClient = new OpenAI({ apiKey: config.openaiApiKey });

export const openai = config.langfuse.enabled
  ? observeOpenAI(baseClient, { traceName: 'whatsapp-turn' })
  : baseClient;
