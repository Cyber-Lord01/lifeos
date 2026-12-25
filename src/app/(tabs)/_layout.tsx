import React from 'react';
import { ApplicationShell } from '../../components/navigation/ApplicationShell';
import { useLifeOS } from '../../context/LifeOSContext';

export default function TabLayout() {
  const { isAuthenticated, isLoading } = useLifeOS();

  if (isLoading) {
    return null;
  }

  // Prevent rendering protected tab screens while root guard directs unauthenticated users
  if (!isAuthenticated) {
    return null;
  }

  return <ApplicationShell />;
}
