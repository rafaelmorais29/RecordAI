import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { localDay, monthLabel } from '../lib/diary';

const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function DiaryCalendar({ month, changeMonth, counts, openDay, colors }: {
  month: Date;
  changeMonth: (value: Date) => void;
  counts: Map<string, number>;
  openDay: (date: string) => void;
  colors: { bg: string; surface: string; ink: string; muted: string; accent: string; border: string };
}) {
  const [picker, setPicker] = useState(false);
  const [year, setYear] = useState(month.getFullYear());
  const shownYear = month.getFullYear();
  const shownMonth = month.getMonth();
  const offset = new Date(shownYear, shownMonth, 1).getDay();
  const lastDay = new Date(shownYear, shownMonth + 1, 0).getDate();
  const title = monthLabel(month);
  const today = localDay();

  return (
    <View style={[styles.calendar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Mês anterior" style={styles.control} onPress={() => changeMonth(new Date(shownYear, shownMonth - 1, 1))}>
          <Ionicons name="chevron-back" color={colors.accent} size={23} />
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => { setYear(shownYear); setPicker(true); }}>
          <Text style={[styles.title, { color: colors.ink }]}>{title} <Ionicons name="chevron-down" size={15} color={colors.accent} /></Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Próximo mês" style={styles.control} onPress={() => changeMonth(new Date(shownYear, shownMonth + 1, 1))}>
          <Ionicons name="chevron-forward" color={colors.accent} size={23} />
        </Pressable>
      </View>
      <View style={styles.grid}>
        {weekdays.map(day => <Text key={day} style={[styles.column, styles.week, { color: colors.muted }]}>{day}</Text>)}
        {Array.from({ length: Math.ceil((offset + lastDay) / 7) * 7 }, (_, index) => {
          const day = index - offset + 1;
          if (day < 1 || day > lastDay) return <View key={index} style={styles.column} />;
          const date = localDay(new Date(shownYear, shownMonth, day));
          const count = counts.get(date) || 0;
          return (
            <Pressable key={date} accessibilityRole="button" accessibilityLabel={`${date}, ${count} memórias`} style={[styles.column, styles.day]}
              onPress={() => openDay(date)}>
              <Text style={{ color: count ? colors.accent : colors.ink, fontWeight: date === today || count ? '700' : '400' }}>{day}</Text>
              {!!count && <View style={[styles.dot, { backgroundColor: colors.accent }]} />}
            </Pressable>
          );
        })}
      </View>
      <Modal visible={picker} animationType="fade" transparent onRequestClose={() => setPicker(false)}>
        <View style={styles.overlay}>
          <View accessibilityViewIsModal style={[styles.picker, { backgroundColor: colors.bg }]}>
            <View style={styles.bar}>
              <Pressable accessibilityRole="button" accessibilityLabel="Ano anterior" style={styles.control} onPress={() => setYear(value => value - 1)}>
                <Ionicons name="chevron-back" color={colors.accent} size={23} />
              </Pressable>
              <Text style={[styles.title, { color: colors.ink }]}>{year}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Próximo ano" style={styles.control} onPress={() => setYear(value => value + 1)}>
                <Ionicons name="chevron-forward" color={colors.accent} size={23} />
              </Pressable>
            </View>
            <View style={styles.grid}>
              {months.map((name, index) => (
                <Pressable key={name} accessibilityRole="button" style={styles.month} onPress={() => {
                  changeMonth(new Date(year, index, 1));
                  setPicker(false);
                }}>
                  <Text style={{ color: colors.ink }}>{name}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable accessibilityRole="button" style={styles.control} onPress={() => setPicker(false)}><Text style={{ color: colors.accent }}>Fechar</Text></Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  calendar: { borderWidth: 1, borderRadius: 18, padding: 12, marginTop: 18 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 19, fontWeight: '600' },
  control: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  column: { width: '14.2857%' },
  week: { textAlign: 'center', paddingVertical: 12, fontSize: 12 },
  day: { minHeight: 46, alignItems: 'center', justifyContent: 'center', gap: 3 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#15112199' },
  picker: { width: '100%', maxWidth: 350, padding: 16, borderRadius: 18 },
  month: { width: '25%', alignItems: 'center', justifyContent: 'center', minHeight: 46 },
});
