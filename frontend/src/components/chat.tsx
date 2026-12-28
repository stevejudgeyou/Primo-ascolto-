// Step 10: i pezzi comuni della chat (persona e psicologo).
import Feather from "@react-native-vector-icons/feather";
import { ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export type ChatMessage = { id: string; sender: "person" | "psy"; text: string; created_at: string; risk: boolean; author?: string };
export const CHAT_POLL_MS = 10_000;
export const MAX_MESSAGE = 2000;

function time(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function Bubbles({ messages, me, empty }: { messages: ChatMessage[]; me: "person" | "psy"; empty: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (!messages.length) return <Text style={styles.empty}>{empty}</Text>;
  return (
    <View style={{ gap: spacing.sm }}>
      {messages.map((m, i) => {
        const mine = m.sender === me;
        // Solo per lo psicologo: alla persona il proprio messaggio in rosso sembrerebbe un rimprovero
        const risk = m.risk && me === "psy";
        return (
          <View key={m.id} style={[styles.bubble, mine ? styles.mine : styles.theirs, risk && styles.risk]} testID={`chat-message-${i}`}>
            {risk ? (
              <View style={styles.riskRow}>
                <Feather name="alert-triangle" size={14} color={colors.error} />
                <Text style={styles.riskText}>Possibile pericolo: alla persona sono stati mostrati i numeri di emergenza.</Text>
              </View>
            ) : null}
            {m.author && !mine ? <Text style={styles.author}>{m.author}</Text> : null}
            <Text style={[styles.text, mine && styles.textMine]}>{m.text}</Text>
            <Text style={[styles.time, mine && styles.timeMine]}>{time(m.created_at)}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function Composer({
  value,
  onChange,
  onSend,
  busy,
  disabled,
  children,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  busy: boolean;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const can = value.trim().length > 0 && !busy && !disabled;
  return (
    <View style={{ gap: spacing.sm }}>
      {children}
      <View style={styles.composer}>
        <TextInput
          testID="chat-input"
          aria-label="Scrivi un messaggio"
          value={value}
          onChangeText={onChange}
          placeholder="Scrivi un messaggio"
          placeholderTextColor={colors.muted}
          multiline
          maxLength={MAX_MESSAGE}
          style={styles.input}
        />
        <Pressable
          testID="chat-send-button"
          accessibilityRole="button"
          accessibilityLabel="Invia"
          disabled={!can}
          onPress={onSend}
          style={[styles.send, !can && { opacity: 0.4 }]}
        >
          <Feather name="send" size={20} color={colors.onBrandPrimary} />
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  empty: { fontFamily: fonts.text, fontSize: fontSize.base, color: c.muted, textAlign: "center", paddingVertical: spacing.xl },
  bubble: { maxWidth: "85%", paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.lg, gap: 4 },
  mine: { alignSelf: "flex-end", backgroundColor: c.brandPrimary, borderBottomRightRadius: radius.sm },
  theirs: { alignSelf: "flex-start", backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, borderBottomLeftRadius: radius.sm },
  risk: { borderWidth: 2, borderColor: c.error },
  riskRow: { flexDirection: "row", gap: 4, alignItems: "flex-start" },
  riskText: { flex: 1, fontFamily: fonts.text, fontSize: fontSize.sm, fontWeight: "700", color: c.error },
  text: { fontFamily: fonts.text, fontSize: fontSize.lg, lineHeight: 22, color: c.onSurface },
  textMine: { color: c.onBrandPrimary },
  time: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted, alignSelf: "flex-end" },
  timeMine: { color: c.onBrandPrimary, opacity: 0.8 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 140,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: c.borderControl,
    backgroundColor: c.surfaceSecondary,
    paddingHorizontal: spacing.lg,
    paddingTop: 13,
    paddingBottom: 13,
    fontFamily: fonts.text,
    fontSize: fontSize.lg,
    color: c.onSurface,
  },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: c.brandPrimary },
  author: { fontFamily: fonts.text, fontSize: fontSize.sm, fontWeight: "700", color: c.brandPrimary },
}));
