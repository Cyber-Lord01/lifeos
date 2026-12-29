import React from 'react';
import { FloatingHelpButton } from './FloatingHelpButton';
import { WelcomeExperienceModal } from './WelcomeExperienceModal';
import { InteractiveTutorialOverlay } from './InteractiveTutorialOverlay';
import { ContextualHelpCentreModal } from './ContextualHelpCentreModal';

/**
 * Single authoritative host mounted inside RootNavigationGuard so the learning
 * experience spans all 5 tabs AND the modal /copilot route without remounting.
 */
export const LearningSystemHost: React.FC = () => {
  return (
    <>
      <FloatingHelpButton />
      <WelcomeExperienceModal />
      <InteractiveTutorialOverlay />
      <ContextualHelpCentreModal />
    </>
  );
};
