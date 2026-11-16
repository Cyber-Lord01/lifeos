import React, { useState } from 'react';
import {
  View,
  TextInput,
  StyleSheet,
  Pressable,
} from 'react-native';
import { Plus, Mic, ArrowUp } from 'lucide-react-native';
import { Colors, Fonts as FontFamily, BorderRadius } from '../../constants/theme';

interface CopilotInputDockProps {
  onSendMessage: (text: string) => void;
  onQuickPlusPress?: () => void;
  isThinking?: boolean;
}

export const CopilotInputDock: React.FC<CopilotInputDockProps> = ({
  onSendMessage,
  onQuickPlusPress,
  isThinking = false,
}) => {
  const [inputText, setInputText] = useState('');
  const [voiceActive, setVoiceActive] = useState(false);

  const handleSend = () => {
    if (isThinking) return;
    const trimmed = inputText.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setInputText('');
  };

  return (
    <View style={styles.dockOuter}>
      <View testID="lifeos-input-group" style={styles.pillContainer}>
        {/* Left Plus Button */}
        <Pressable
          onPress={onQuickPlusPress}
          disabled={isThinking}
          style={({ pressed }) => [
            styles.plusButton,
            isThinking && styles.buttonDisabled,
            pressed && !isThinking && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ disabled: isThinking }}
          accessibilityLabel="Add attachment or quick prompt"
          hitSlop={8}
        >
          <Plus size={20} color={Colors.onSurfaceVariant} strokeWidth={2.1} />
        </Pressable>

        {/* Text Input */}
        <TextInput
          value={inputText}
          onChangeText={setInputText}
          onSubmitEditing={handleSend}
          returnKeyType="send"
          placeholder={
            isThinking
              ? 'Thinking...'
              : 'Ask LifeOS anything or plan your day...'
          }
          placeholderTextColor={Colors.outline}
          style={styles.textInput}
          accessibilityLabel="Ask LifeOS Copilot anything"
        />

        {/* Calm Voice Ripple Button */}
        <Pressable
          onPress={() => setVoiceActive((prev) => !prev)}
          style={({ pressed }) => [
            styles.voiceButton,
            voiceActive && styles.voiceButtonActive,
            pressed && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ selected: voiceActive }}
          accessibilityLabel="Voice input"
          hitSlop={8}
        >
          <Mic
            size={19}
            color={
              voiceActive
                ? Colors.onSecondaryContainer
                : Colors.onTertiaryFixed
            }
            strokeWidth={2}
          />
        </Pressable>

        {/* Send Button */}
        <Pressable
          onPress={handleSend}
          disabled={isThinking}
          style={({ pressed }) => [
            styles.sendButton,
            isThinking && styles.buttonDisabled,
            pressed && !isThinking && styles.buttonPressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ disabled: isThinking }}
          accessibilityLabel="Send message to LifeOS Copilot"
          hitSlop={8}
        >
          <ArrowUp size={19} color="#FFFFFF" strokeWidth={2.4} />
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  dockOuter: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 16,
    backgroundColor: 'rgba(249, 249, 255, 0.92)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(223, 226, 237, 0.45)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.05,
    shadowRadius: 20,
    elevation: 6,
  },
  pillContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surfaceContainerLowest, // #FFFFFF
    borderRadius: BorderRadius.full,
    paddingVertical: 6,
    paddingLeft: 12,
    paddingRight: 6,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.25)',
    shadowColor: '#20242C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  plusButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
    fontFamily: FontFamily.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurface,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  voiceButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(228, 225, 239, 0.72)', // tertiary-fixed/70
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceButtonActive: {
    backgroundColor: Colors.secondaryContainer,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.96 }],
  },
  buttonDisabled: {
    opacity: 0.45,
  },
});
