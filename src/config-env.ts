import * as process from 'process';

// Load environment variables from .env file natively in supported Node versions
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch (error) {
    // Silent ignore if the .env file is not found (e.g. configured directly via system env)
  }
}
