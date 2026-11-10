import React, { useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Sprout } from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../constants/theme';
import { useLifeOS } from '../context/LifeOSContext';
import { CopilotTopBar } from '../components/copilot/CopilotTopBar';
import { CopilotHeroSection } from '../components/copilot/CopilotHeroSection';
import { CopilotMessageItem } from '../components/copilot/CopilotMessageItem';
import { ProactiveInsightBanner } from '../components/copilot/ProactiveInsightBanner';
import { CopilotInputDock } from '../components/copilot/CopilotInputDock';

export default function CopilotModal() {
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);

  const {
    user,
    bills,
    chatMessages,
    isAssistantThinking,
    sendChatMessage,
    applyBentoAction,
    cancelBentoAction,
    payBill,
  } = useLifeOS();

  const firstName = user.name.split(' ')[0] || 'Alex';
  const unpaidBills = bills.filter((b) => !b.isPaid);
  const primaryUtilityBill =
    unpaidBills.find((b) => b.isDueTomorrow) ||
    unpaidBills[0] ||
    bills[0];

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)' as any);
    }
  };

  const handleSendMessage = (queryText: string) => {
    sendChatMessage(queryText);
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 120);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* 1. Sticky Top App Bar */}
        <CopilotTopBar
          onBackPress={handleBack}
          onProfilePress={() => router.push('/(tabs)/profile' as any)}
        />

        {/* 2. Scrollable Conversational Stream */}
        <ScrollView
          ref={scrollRef}
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Status Context Bar, Warm Greeting Hero Card & Suggested Prompts Carousel */}
          <CopilotHeroSection
            firstName={firstName}
            onSelectPrompt={handleSendMessage}
          />

          {/* Chronological Conversation Stream */}
          <View style={styles.streamContainer}>
            {chatMessages.map((msg) => (
              <CopilotMessageItem
                key={msg.id}
                message={msg}
                onApplyBentoAction={applyBentoAction}
                onCancelBentoAction={cancelBentoAction}
              />
            ))}

            {/* Calm Thinking Indicator when preparing response */}
            {isAssistantThinking && (
              <View style={styles.thinkingRow}>
                <View style={styles.thinkingAvatar}>
                  <Sprout size={16} color={Colors.primary} strokeWidth={2.1} />
                </View>
                <View style={styles.thinkingBubble}>
                  <Text style={styles.thinkingText}>
                    Synthesizing your schedule & priorities...
                  </Text>
                </View>
              </View>
            )}

            {/* Proactive Intelligence Hint Card */}
            {user.smartBillWarnings &&
              user.companionInsightFrequency !== 'Paused' && (
                <ProactiveInsightBanner
                  primaryBill={primaryUtilityBill}
                  onConfirmPreauthorize={payBill}
                />
              )}
          </View>
        </ScrollView>

        {/* 3. Fixed Bottom Message Input Dock */}
        <CopilotInputDock
          onSendMessage={handleSendMessage}
          onQuickPlusPress={() =>
            handleSendMessage('Summarize today’s priorities.')
          }
          isThinking={isAssistantThinking}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background, // #F9F9FF
  },
  keyboardContainer: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 28,
  },
  streamContainer: {
    paddingHorizontal: 20,
    gap: 22,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thinkingAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.primaryFixed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thinkingBubble: {
    backgroundColor: Colors.surfaceContainerLowest,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderTopLeftRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.2)',
  },
  thinkingText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    color: Colors.secondary,
  },
});
