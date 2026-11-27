import { Queue } from 'bullmq';
import { createBullMQConnection } from '@/lib/redis';

const globalForQueues = globalThis as unknown as {
  chatGenerationQueue?: Queue<ChatGenerationJobData>;
  comparisonQueue?: Queue<ComparisonJobData>;
  documentProcessingQueue?: Queue<DocumentProcessingJobData>;
  researchQueue?: Queue<ResearchJobData>;
};

export interface ChatGenerationJobData {
  messageId: string;
  conversationId: string;
  workspaceId: string;
  userId: string;
  providerId: string;
  providerType?: string;
  modelId: string;
  modelKey: string;
  credentialId: string;
}

export interface ComparisonJobData {
  comparisonResponseId: string;
  comparisonId: string;
  workspaceId: string;
  userId: string;
  providerId: string;
  modelId: string;
  modelKey: string;
  credentialId: string;
  prompt: string;
}

export interface DocumentProcessingJobData {
  documentId: string;
  projectId: string;
}

export interface ResearchJobData {
  sessionId: string;
}

export const chatGenerationQueue: Queue<ChatGenerationJobData> =
  globalForQueues.chatGenerationQueue ??
  new Queue<ChatGenerationJobData>('chat-generation', {
    connection: createBullMQConnection(),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: { age: 24 * 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  });

export const comparisonQueue: Queue<ComparisonJobData> =
  globalForQueues.comparisonQueue ??
  new Queue<ComparisonJobData>('comparison-generation', {
    connection: createBullMQConnection(),
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: { age: 24 * 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  });

export const documentProcessingQueue: Queue<DocumentProcessingJobData> =
  globalForQueues.documentProcessingQueue ??
  new Queue<DocumentProcessingJobData>('document-processing', {
    connection: createBullMQConnection(),
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { age: 24 * 3600, count: 500 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  });

export const researchQueue: Queue<ResearchJobData> =
  globalForQueues.researchQueue ??
  new Queue<ResearchJobData>('research', {
    connection: createBullMQConnection(),
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { age: 24 * 3600, count: 500 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  });

if (process.env.NODE_ENV !== 'production') {
  globalForQueues.chatGenerationQueue = chatGenerationQueue;
  globalForQueues.comparisonQueue = comparisonQueue;
  globalForQueues.documentProcessingQueue = documentProcessingQueue;
  globalForQueues.researchQueue = researchQueue;
}
