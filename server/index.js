const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { v4: uuidv4 } = require('uuid');
const config = require('./config/env');
const connectDB = require('./config/db');
const errorHandler = require('./middleware/errorHandler');

// Import routes
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const memberRoutes = require('./routes/members');
const trainerRoutes = require('./routes/trainers');
const membershipPlanRoutes = require('./routes/membershipPlans');
const membershipRoutes = require('./routes/memberships');
const paymentRoutes = require('./routes/payments');
const attendanceRoutes = require('./routes/attendance');
const biometricRoutes = require('./routes/biometrics');
const trainerAllocationRoutes = require('./routes/trainerAllocations');
const trainerAvailabilityRoutes = require('./routes/trainerAvailabilities');
const gymTimingRoutes = require('./routes/gymTimings');
const timeSlotRoutes = require('./routes/timeSlots');
const notificationRoutes = require('./routes/notifications');
const dashboardRoutes = require('./routes/dashboard');
const reportRoutes = require('./routes/reports');
const settingRoutes = require('./routes/settings');
const auditLogRoutes = require('./routes/auditLogs');
const registrationRoutes = require('./routes/registration');
const swaggerUi = require('swagger-ui-express');
const swaggerDocument = require('./docs/swagger');

const app = express();
app.set('trust proxy', 1);

// Middleware
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'frame-ancestors': ["'self'", 'https://vinofitnessstudio.vercel.app', 'http://localhost:5173', 'http://127.0.0.1:5173'],
    },
  },
}));
app.use(cors(config.cors));
app.use(cookieParser());
// Template 64 KiB + optional image 512 KiB + Base64 overhead and metadata.
app.use('/api/attendance/biometric', express.json({ limit: '100kb' }));
app.use('/api/biometrics', express.json({ limit: '800kb' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Request tracing (API Gateway correlation) and logging middleware
app.use((req, res, next) => {
  req.id = req.headers['x-request-id'] || uuidv4();
  res.setHeader('X-Request-ID', req.id);
  console.log(`[${req.id.slice(0, 8)}] ${req.method} ${req.path}`);
  next();
});

const createRateLimiter = (windowMs, limit, message, options = {}) => {
  const limiterConfig = {
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ success: false, error: message }),
    ...options,
  };

  return rateLimit(limiterConfig);
};
app.use('/api/auth/login', createRateLimiter(
  15 * 60 * 1000,
  config.nodeEnv === 'production' ? 10 : 1000,
  'Too many failed login attempts. Try again in 15 minutes.',
  { skipSuccessfulRequests: true },
));
app.use('/api/auth/refresh', createRateLimiter(15 * 60 * 1000, 30, 'Too many token refresh requests. Try again later.'));
app.use('/api/registration/checkout', createRateLimiter(60 * 1000, 10, 'Too many checkout attempts. Try again in one minute.'));
app.use('/api/registration/verify-payment', createRateLimiter(60 * 1000, 20, 'Too many payment verification attempts. Try again in one minute.'));
app.use('/api/registration', createRateLimiter(
  15 * 60 * 1000,
  config.nodeEnv === 'production' ? 120 : 1000,
  'Too many registration requests. Try again later.',
));
app.use('/api/payments', createRateLimiter(60 * 1000, 20, 'Too many payment requests. Try again later.'));
app.use('/api/biometrics', createRateLimiter(60 * 1000, 20, 'Too many biometric requests. Try again later.'));
app.use('/api/attendance/biometric', createRateLimiter(60 * 1000, 120, 'Too many scanner requests. Pause and retry shortly.'));
app.use('/api/attendance', createRateLimiter(60 * 1000, 30, 'Too many attendance requests. Try again later.', { skip: req => req.path.startsWith('/biometric/') }));

app.use('/api', require('./middleware/queryValidation'));

// Mount routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/trainers', trainerRoutes);
app.use('/api/membership-plans', membershipPlanRoutes);
app.use('/api/memberships', membershipRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/biometrics', biometricRoutes);
app.use('/api/trainer-allocations', trainerAllocationRoutes);
app.use('/api/trainer-availabilities', trainerAvailabilityRoutes);
app.use('/api/gym-timings', gymTimingRoutes);
app.use('/api/time-slots', timeSlotRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/settings', settingRoutes);
app.use('/api/audit-logs', auditLogRoutes);
app.use('/api/registration', registrationRoutes);

// Swagger API Documentation routes
const swaggerOptions = {
  customCss: '.swagger-ui .topbar { display: none } body { background-color: #0c0f0d; color: #f5f5f7; } .swagger-ui { filter: invert(88%) hue-rotate(180deg); } .swagger-ui .wrapper { max-width: 1200px; margin: 0 auto; }',
  customSiteTitle: 'Vino Fitness Studio — API Documentation',
};
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, swaggerOptions));
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, swaggerOptions));
app.get('/api-docs.json', (req, res) => res.json(swaggerDocument));

// Health check endpoint (for K8s Liveness & Readiness Probes and Load Balancers)
app.get('/api/health', (req, res) => {
  const databaseReady = require('mongoose').connection.readyState === 1;
  const healthy = databaseReady;

  res.status(healthy ? 200 : 503).json({
    success: healthy,
    status: healthy ? 'UP' : 'DOWN',
    message: healthy ? 'Vino Fitness Studio API is ready' : 'Database connection unavailable',
    services: {
      database: databaseReady ? 'connected' : 'unavailable',
    },
    uptime: Math.floor(process.uptime()),
    memoryUsageMB: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    timestamp: new Date().toISOString(),
  });
});

// Error handler
app.use(errorHandler);

const PORT = config.port;

const start = async () => {
  config.validate();
  await connectDB();
  await require('./services/kioskBootstrap').ensureKioskAccount();
  await require('./services/lifecycleService').reconcile();
  const lifecycleTimer = setInterval(() => require('./services/lifecycleService').reconcile().catch(error => console.error(JSON.stringify({ event: 'lifecycle_error', message: error.message }))), 60000);
  lifecycleTimer.unref();
  return app.listen(PORT, () => {
    console.log(`Server running in ${config.nodeEnv} mode on port ${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/api/health`);
  });
};

if (require.main === module) {
  start().then((server) => {
    let shuttingDown = false;
    const shutdown = (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`Received ${signal}; closing HTTP and database connections`);
      server.close((error) => {
        if (error) {
          console.error(`HTTP server shutdown failed: ${error.message}`);
          process.exitCode = 1;
        }
        require('mongoose').disconnect().catch((disconnectError) => {
          console.error(`MongoDB shutdown failed: ${disconnectError.message}`);
          process.exitCode = 1;
        });
      });
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  }).catch((error) => {
    console.error(`Server startup failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { app, start };
