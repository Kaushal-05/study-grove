// Vercel's nested auth route explicitly forwards OAuth start and callback
// requests to the shared Express app in server/index.js.
import app from '../../server/index.js';

export default app;
