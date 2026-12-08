import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export type Palette = ReturnType<typeof palette>;

export function palette(dark: boolean, primary: string) {
  const accents: Record<string, string> = { '#4946a8': '#4946A8', '#8c3155': '#8C3155', '#86501f': '#86501F' };
  const accessibleAccent = accents[primary.toLowerCase()] || '#AD3125';
  return {
    bg: dark ? '#171513' : '#F7F3EB',
    surface: dark ? '#231D1A' : '#FFFCF6',
    ink: dark ? '#FAECE2' : '#211814',
    muted: dark ? '#C0AAA0' : '#63534B',
    border: dark ? '#493933' : '#DACCC2',
    accent: dark ? '#FFA08A' : accessibleAccent,
    button: dark ? '#FFA08A' : accessibleAccent,
    onButton: dark ? '#291612' : '#FFFFFF',
    danger: dark ? '#FFAA9B' : '#A42822',
    soft: dark ? '#3B2620' : '#F5DED3',
    matte: dark ? '#141211' : '#E7DCD0',
  };
}

export function confirmAction(title: string, detail: string, label: string, action: () => void, destructive = true) {
  if (Platform.OS === 'web') {
    if (window.confirm([title, detail].join('\n\n'))) action();
  } else {
    Alert.alert(title, detail, [
      { text: 'Cancelar', style: 'cancel' },
      { text: label, style: destructive ? 'destructive' : 'default', onPress: action },
    ]);
  }
}

export function Action({ label, icon, onPress, colors, tone, disabled, compact }: {
  label: string; icon?: IconName; onPress: () => void; colors: Palette;
  tone?: 'primary' | 'danger'; disabled?: boolean; compact?: boolean;
}) {
  const color = tone === 'primary' ? colors.onButton : tone === 'danger' ? colors.danger : colors.accent;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      onPress={onPress} style={({ pressed }) => [
        styles.action,
        compact && styles.compact,
        { opacity: disabled ? 0.45 : pressed ? 0.7 : 1, backgroundColor: tone === 'primary' ? colors.button : 'transparent' },
      ]}>
      {icon && <Ionicons name={icon} size={20} color={color} />}
      {!compact && <Text style={[styles.label, { color }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, colors, ...props }: TextInputProps & { label: string; colors: Palette }) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.muted }]}>{label}</Text>
      <TextInput {...props} accessibilityLabel={label} placeholderTextColor={colors.muted}
        style={[styles.input, { color: colors.ink, borderColor: colors.border, backgroundColor: colors.surface }, props.multiline && styles.multiline, props.style]} />
    </View>
  );
}

export function Feedback({ text, colors, onDismiss }: { text: string; colors: Palette; onDismiss: () => void }) {
  return text ? (
    <View style={[styles.notice, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: colors.ink }}>{text}</Text>
      <Action icon="close" compact label="Fechar aviso" onPress={onDismiss} colors={colors} />
    </View>
  ) : null;
}

export function Empty({ icon, title, detail, colors, children }: {
  icon: IconName; title: string; detail?: string; colors: Palette; children?: ReactNode;
}) {
  return (
    <View style={[styles.empty, { borderColor: colors.border }]}>
      <Ionicons name={icon} size={31} color={colors.accent} />
      <Text style={[styles.emptyTitle, { color: colors.ink }]}>{title}</Text>
      {detail && <Text style={[styles.detail, { color: colors.muted }]}>{detail}</Text>}
      {children}
    </View>
  );
}

export const journalFont = Platform.select({ ios: 'Georgia', android: 'serif', web: 'Georgia, serif', default: 'serif' });

export function ArchiveMark({ color, size = 25 }: { color: string; size?: number }) {
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size + 4, height: size + 4 }}>
    <View style={{ position: 'absolute', left: 3, top: 1, width: size - 4, height: size - 3, borderWidth: 1.5, borderColor: color, transform: [{ rotate: '-13deg' }] }} />
    <View style={{ position: 'absolute', left: 7, top: 6, width: size - 4, height: size - 3, borderWidth: 1.5, borderColor: color }} />
    <View style={{ position: 'absolute', left: 11, top: 11, width: 4, height: 4, backgroundColor: color, borderRadius: 2 }} />
  </View>;
}

const styles = StyleSheet.create({
  action: { minHeight: 44, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  compact: { width: 44, paddingHorizontal: 0 },
  label: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  field: { gap: 6, marginBottom: 14, minWidth: 0 },
  input: { fontSize: 16, paddingHorizontal: 12, paddingVertical: 10, minHeight: 46, borderBottomWidth: 1, borderRadius: 2 },
  multiline: { minHeight: 104, textAlignVertical: 'top' },
  notice: { marginVertical: 8, paddingLeft: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 12 },
  empty: { alignItems: 'flex-start', marginVertical: 16, paddingVertical: 22, gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  emptyTitle: { fontFamily: journalFont, fontSize: 24 },
  detail: { fontSize: 15, lineHeight: 22 },
});
