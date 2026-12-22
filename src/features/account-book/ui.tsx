import { useState, type ReactNode } from "react";
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { createThemedStyles, useAppTheme } from "@/ui/ThemeProvider";
import { darkColors } from "@/ui/theme";
import { bookError, validDate } from "./model";

export const useLedgerStyles = createThemedStyles(colors => {
  const dark = colors === darkColors;
  const accent = dark ? "#FDBA74" : "#C2410C";
  const accentSoft = dark ? "#422D23" : "#FFF1E5";
  const onAccent = colors.onAccent;
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    screenBody: { width: "100%", maxWidth: 680, alignSelf: "center", padding: 16, gap: 16 },
    hero: { borderRadius: 24, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: 16, gap: 12 },
    heading: { fontSize: 30, lineHeight: 38, fontWeight: "900", color: colors.ink },
    detailHeading: { fontSize: 24, lineHeight: 32, fontWeight: "800", color: colors.ink },
    eyebrow: { fontSize: 12, lineHeight: 18, letterSpacing: 1.2, fontWeight: "700", color: accent },
    card: { borderRadius: 16, backgroundColor: colors.surface, padding: 16, borderWidth: 1, borderColor: colors.line, gap: 12 },
    item: { borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.background, gap: 10 },
    folder: { width: 40, height: 40, borderRadius: 16, backgroundColor: accentSoft, alignItems: "center", justifyContent: "center" },
    title: { fontSize: 18, lineHeight: 24, fontWeight: "800", color: colors.ink },
    text: { fontSize: 14, lineHeight: 21, color: colors.ink },
    hint: { fontSize: 13, lineHeight: 20, color: colors.muted },
    amount: { fontSize: 18, lineHeight: 24, fontWeight: "700", color: colors.ink, fontVariant: ["tabular-nums"] },
    income: { color: colors.blue },
    expense: { color: colors.danger },
    pill: { backgroundColor: accentSoft, borderRadius: 14, color: accent, paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: "700", overflow: "hidden" },
    metrics: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    metric: { flexBasis: "46%", flexGrow: 1, padding: 12, gap: 4, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
    row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
    pagination: { justifyContent: "center" },
    tableRow: { flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderColor: colors.line, minHeight: 44 },
    tableHeader: { backgroundColor: colors.background },
    tableCell: { width: 120, padding: 8 },
    tableDate: { width: 96, padding: 6 },
    tableTitle: { width: 94, padding: 6 },
    tableAmount: { width: 104, padding: 6, textAlign: "right", fontVariant: ["tabular-nums"] },
    inline: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    stack: { gap: 12 },
    grow: { flex: 1, minWidth: 120 },
    input: { minHeight: 44, borderWidth: 1, borderColor: colors.blueLine, borderRadius: 12, padding: 10, backgroundColor: colors.background, color: colors.ink, fontSize: 14, lineHeight: 21 },
    field: { gap: 6 },
    chip: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.line, justifyContent: "center", backgroundColor: colors.background },
    equalChip: { flex: 1, paddingHorizontal: 6 },
    centered: { textAlign: "center" },
    selected: { backgroundColor: accent, borderColor: accent },
    selectedText: { color: onAccent },
    button: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: accent, backgroundColor: accent, justifyContent: "center", alignItems: "center" },
    secondaryButton: { backgroundColor: colors.surface, borderColor: colors.line },
    buttonText: { fontSize: 14, lineHeight: 21, fontWeight: "700", color: onAccent, textAlign: "center" },
    secondaryText: { color: colors.ink },
    inactive: { opacity: 0.55 },
    error: { padding: 14, backgroundColor: colors.dangerSoft, borderRadius: 12, gap: 8, marginBottom: 12 },
    errorText: { fontSize: 14, lineHeight: 22, color: colors.danger },
    sheet: { flex: 1, backgroundColor: colors.background },
    sheetBody: { padding: 20, paddingBottom: 48, gap: 12, width: "100%", maxWidth: 680, alignSelf: "center" },
    chartTrack: { height: 12, borderRadius: 6, backgroundColor: colors.blueSoft, overflow: "hidden" },
    chartBar: { height: 12, backgroundColor: colors.blue, borderRadius: 6 },
    chartExpense: { backgroundColor: colors.danger },
    chartMonths: { gap: 4, paddingBottom: 8 },
    chartMonth: { minWidth: 44, alignItems: "center", gap: 4 },
    monthBars: { height: 96, flexDirection: "row", gap: 3, alignItems: "flex-end" },
    monthBar: { width: 10, borderRadius: 4 },
  });
});

/** 장부 화면 콘텐츠를 안전 영역과 스크롤 안에 배치한다. 하단 시스템 영역만큼 최소 여백을 확보한다. */
export function LedgerScreen({ children }: { children: ReactNode }) {
  const styles = useLedgerStyles();
  const insets = useSafeAreaInsets();
  return <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={[styles.screenBody, { paddingBottom: Math.max(24, insets.bottom + 16) }]}>
      {children}
    </ScrollView>
  </SafeAreaView>;
}

export function Button({ label, onPress, secondary = false, disabled = false }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean;
}) {
  const styles = useLedgerStyles();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, secondary && styles.secondaryButton, (pressed || disabled) && styles.inactive]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{label}</Text>
  </Pressable>;
}

/** 현재 값을 옵션 이름으로 표시해 선택 결과를 부모에 전달한다. 선택기 진입 시 기존 입력 키보드를 먼저 닫는다. */
export function SelectField({ label, value, options, onChange }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const styles = useLedgerStyles();
  const selected = options.find(option => option.value === value)?.label ?? label;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: selected }}
      accessibilityState={{ expanded: open }} style={[styles.input, styles.inline]} onPress={() => { Keyboard.dismiss(); setOpen(true); }}>
      <Text style={styles.text}>{selected}</Text><Text style={styles.hint}>⌄</Text>
    </Pressable>
    {open && <Sheet title={label} onClose={() => setOpen(false)}>
      {options.map(option => <Button key={option.value} label={option.label} secondary={option.value !== value}
        onPress={() => { onChange(option.value); setOpen(false); }} />)}
    </Sheet>}
  </>;
}

export function LedgerMetrics({ values, boxed = false }: { values: [string, string, ("income" | "expense")?][]; boxed?: boolean }) {
  const styles = useLedgerStyles();
  return <View style={styles.metrics}>{values.map(([label, value, tone]) =>
    <View key={label} style={[styles.metric, boxed && { padding: 16 }]}>
      <Text style={styles.hint}>{label}</Text>
      <Text style={[styles.amount, tone && styles[tone]]}>{value}</Text>
    </View>)}</View>;
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  const styles = useLedgerStyles();
  return <View style={styles.card}>{title && <Text accessibilityRole="header" style={styles.title}>{title}</Text>}{children}</View>;
}

/** 외부 값과 변경 콜백으로 입력을 제어한다. 자리표시자 유무와 별개로 접근성 이름은 항상 제공한다. */
export function Field({ label, value, onChange, numeric, multiline, maxLength = 500, disabled = false, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; numeric?: boolean; multiline?: boolean; maxLength?: number; disabled?: boolean; placeholder?: string;
}) {
  const styles = useLedgerStyles();
  const { colors } = useAppTheme();
  return <View style={styles.field}>{!placeholder && <Text style={styles.text}>{label}</Text>}<TextInput accessibilityLabel={label} style={styles.input}
    value={value} onChangeText={onChange} keyboardType={numeric ? "decimal-pad" : "default"} multiline={multiline}
    placeholder={placeholder} placeholderTextColor={colors.muted} autoCapitalize="none" maxLength={maxLength} editable={!disabled} /></View>;
}

export function Choices<T extends string>({ value, values, onChange, disabled = false, label, equalWidth = false }: {
  value: T; values: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean; label?: string; equalWidth?: boolean;
}) {
  const styles = useLedgerStyles();
  return <View style={styles.field}>{label && <Text style={styles.text}>{label}</Text>}<View style={styles.row}>{values.map(item =>
    <Pressable key={item.value} accessibilityRole="button" accessibilityState={{ selected: value === item.value, disabled }} disabled={disabled}
      onPress={() => onChange(item.value)} style={[styles.chip, equalWidth && styles.equalChip, value === item.value && styles.selected]}><Text style={[styles.text, equalWidth && styles.centered, value === item.value && styles.selectedText]}>{item.label}</Text></Pressable>)}</View></View>;
}

/** 명시된 메시지를 우선 표시하고, 없으면 전달된 장부 오류를 표시한다. 재시도 콜백이 있는 경우 버튼을 연결한다. */
export function ErrorBox({ message, error, onRetry }: { message?: string | null; error?: unknown; onRetry?: () => void }) {
  const styles = useLedgerStyles();
  const text = message ?? (error ? bookError(error) : null);
  return text ? <View accessibilityLiveRegion="polite" style={styles.error}><Text accessibilityRole="alert" style={styles.errorText}>{text}</Text>
    {onRetry && <Button label="다시 불러오기" secondary onPress={onRetry} />}</View> : null;
}

export function Loading() {
  const { colors } = useAppTheme();
  return <ActivityIndicator color={colors.blue} accessibilityLabel="가계부 불러오는 중" style={{ marginVertical: 20 }} />;
}

/** 장부용 모달 화면을 그린다. 작업 중에는 OS 뒤로 가기와 화면의 닫기 동작을 막는다. */
export function Sheet({ title, children, onClose, busy = false }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean }) {
  const styles = useLedgerStyles();
  // iOS에서만 키보드 여백을 보정하고 Android는 기본 화면 크기 조정을 사용한다.
  return <Modal visible animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}><SafeAreaView style={styles.sheet}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.sheetBody}>
        <View style={styles.row}><Text accessibilityRole="header" style={[styles.title, styles.grow]}>{title}</Text><Button label="닫기" secondary disabled={busy} onPress={onClose} /></View>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView></Modal>;
}

/** 기존 날짜에서 연·월을 열고, 실제로 존재하는 날을 선택하면 검증된 날짜 문자열을 넘긴다. */
export function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const styles = useLedgerStyles();
  const [open, setOpen] = useState(false);

  // 열기 전 현재 날짜를 기준으로 입력을 준비한다. 유효한 연도 범위에 속하는 달의 일수만 표시한다.
  const initial = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : new Date().toISOString().slice(0, 10);
  const [year, setYear] = useState(initial.slice(0, 4)), [month, setMonth] = useState(Number(initial.slice(5, 7)));
  const days = Number(year) >= 2000 && Number(year) <= 9999 ? new Date(Number(year), month, 0).getDate() : 0;
  return <View style={styles.field}><Text style={styles.text}>{label}</Text><Button label={value || "날짜 선택"} secondary onPress={() => {
    Keyboard.dismiss();
    setYear(initial.slice(0, 4));
    setMonth(Number(initial.slice(5, 7)));
    setOpen(true);
  }} />{open && <Sheet title={label} onClose={() => setOpen(false)}>
    <Field label="연도" value={year} onChange={setYear} numeric maxLength={4} />
    <Choices value={String(month)} values={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}월` }))} onChange={v => setMonth(Number(v))} />
    <View style={styles.row}>{Array.from({ length: days }, (_, i) => i + 1).map(day => <Pressable key={day} accessibilityRole="button" accessibilityLabel={`${year}년 ${month}월 ${day}일`}
      style={styles.chip} onPress={() => { onChange(validDate(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`)); setOpen(false); }}><Text style={styles.text}>{day}</Text></Pressable>)}</View>
  </Sheet>}</View>;
}
