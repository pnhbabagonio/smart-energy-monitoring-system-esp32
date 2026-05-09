/**
 * main.js — Application entry point
 * Bootstraps dashboard, charts, and alerts modules.
 */

import { initDashboard } from './dashboard.js';
import { initCharts }    from './charts.js';
import { initAlerts }    from './alerts.js';

initDashboard();
initCharts();
initAlerts();