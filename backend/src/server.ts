import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';

import authRoutes from './routes/auth.routes';
import patientRoutes from './routes/patient.routes';
import recordsRoutes from './routes/records.routes';
import aiRoutes from './routes/ai.routes';
import emergencyRoutes from './routes/emergency.routes';
import analyticsRoutes from './routes/analytics.routes';
import conditionsRoutes from './routes/conditions.routes';
import vaccinationsRoutes from './routes/vaccinations.routes';
import { assertAuthConfig } from './config/auth.config';

dotenv.config();

try {
  assertAuthConfig();
} catch (error) {
  console.error(`❌ Refusing to start: ${(error as Error).message}`);
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 5000;

// CORS setup
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://localhost:3000,http://localhost:8080')
  .split(',')
  .map(s => s.trim());

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin) || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      callback(null, true); // Permissive CORS for deployed frontends
    }
  },
  credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static uploaded report files
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/patient', patientRoutes);
app.use('/api/records', recordsRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/emergency', emergencyRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/conditions', conditionsRoutes);
app.use('/api/vaccinations', vaccinationsRoutes);

// Health Check
app.get('/health', (_req, res) => {
  res.json({
    status: 'UP',
    service: 'MedVault Node.js Backend API',
    timestamp: new Date().toISOString()
  });
});

app.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`🚀 MedVault Node.js Backend API listening on port ${PORT}`);
  console.log(`🏥 Health Check: http://localhost:${PORT}/health`);
  console.log(`====================================================`);
});
