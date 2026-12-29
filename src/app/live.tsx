import React from 'react';
import { Redirect } from 'expo-router';

/**
 * Legacy /live alias redirecting straight into the unified Isoline Copilot voice stage.
 */
export default function LiveVoiceRedirectScreen() {
  return <Redirect href={'/copilot?mode=live' as never} />;
}
