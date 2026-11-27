import 'dotenv/config';
import { Worker } from 'bullmq';
import { createBullMQConnection, redis } from '@/lib/redis';
import { pool } from '@/lib/db';
import { processChatGeneration } from '@/lib/worker/chat-generation';
import { createComparisonWorker } from '@/lib/worker/comparison-generation';
import { createDocumentProcessingWorker } from '@/lib/worker/document-processing';
import { createResearchWorker } from '@/lib/worker/research-worker';

console.log('Starting Buddy background workers...');

const chatWorker = new Worker('chat-generation', processChatGeneration, {
  connection: createBullMQConnection(),
  concurrency: 5,
});
const comparisonWorker = createComparisonWorker();
const documentProcessingWorker = createDocumentProcessingWorker();
const researchWorker = createResearchWorker();

const workers = [
  { name: 'ChatWorker', worker: chatWorker },
  { name: 'ComparisonWorker', worker: comparisonWorker },
  { name: 'DocumentWorker', worker: documentProcessingWorker },
  { name: 'ResearchWorker', worker: researchWorker },
];

for (const { name, worker } of workers) {
  worker.on('completed', (job) => {
    console.log(`[${name}] Job ${job.id} completed`);
  });
  worker.on('failed', (job, err) => {
    console.error(`[${name}] Job ${job?.id} failed:`, err.message);
  });
  worker.on('error', (err) => {
    console.error(`[${name}] Worker error:`, err.message);
  });
}

console.log('BullMQ Workers active: [chat-generation, comparison-generation, document-processing, research]');

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('Stopping workers gracefully...');
  await Promise.allSettled([
    chatWorker.close(),
    comparisonWorker.close(),
    documentProcessingWorker.close(),
    researchWorker.close(),
    redis.quit(),
    pool.end(),
  ]);
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
