import React from 'react';
import { StyleSheet } from 'react-native';
import { ScreenContainer } from '../../components/common/ScreenContainer';
import { FloatingCopilotPill } from '../../components/common/FloatingCopilotPill';
import { DashboardTopBar } from '../../components/dashboard/DashboardTopBar';
import { GreetingHeader } from '../../components/dashboard/GreetingHeader';
import { TodaysFocusCard } from '../../components/dashboard/TodaysFocusCard';
import { AiInsightCard } from '../../components/dashboard/AiInsightCard';
import { PriorityTasksSection } from '../../components/dashboard/PriorityTasksSection';
import { UpNextSection } from '../../components/dashboard/UpNextSection';
import { FinancialOverviewCard } from '../../components/dashboard/FinancialOverviewCard';
import { Spacing } from '../../constants/theme';

export default function HomeDashboardScreen() {
  return (
    <>
      <ScreenContainer contentContainerStyle={styles.scrollContent}>
        {/* 1. Top Application Bar */}
        <DashboardTopBar />

        {/* 2. Greeting & Live Status Header */}
        <GreetingHeader />

        {/* 3. Today's Focus Card with SVG Progress Ring & Micro Stats */}
        <TodaysFocusCard />

        {/* 4. Contextual AI Insight Card */}
        <AiInsightCard />

        {/* 5. Priority Tasks Section */}
        <PriorityTasksSection />

        {/* 6. Upcoming Schedule Preview ("Up Next") */}
        <UpNextSection />

        {/* 7. Financial Overview & Upcoming Bill Card */}
        <FinancialOverviewCard />
      </ScreenContainer>

      {/* Floating Copilot Trigger */}
      <FloatingCopilotPill />
    </>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: Spacing.bottomDockOffset + 68, // Extra clearance for FloatingCopilotPill + Dock
  },
});
