/**
 * API configuration for Vercel and hosting environments.
 * Requests to /api are handled by Vercel Serverless Functions (/api/index.js).
 * Automatic rewrites also support /.netlify/functions/api for backward compatibility.
 */
import { apiBase } from "../native/platform";

// Inside the Android app the page runs on https://localhost, so /api points at the live site.
export const API_BASE = apiBase();

export const getApiUrl = (action) => {
  if (!action) return API_BASE;
  return `${API_BASE}?action=${encodeURIComponent(action)}`;
};
