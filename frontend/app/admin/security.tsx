// Sicurezza del pannello: codici di riserva nuovi e cambio di telefono. Serve sempre un codice, anche se si è già entrati.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";

import { h1 } from "@/src/a11y";
import { ApiError, api, setAdminToken } from "@/src/api";
import { CodeField, codeMissing, codeReady, RecoveryCodesStep, SetupStep } from "@/src/components/admin-2fa";
import { ShortPage } from "@/src/components/desktop";
import { usePsyScreenStyles as useStyles } from "@/src/components/psy-screen-styles";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";

export default function AdminSecurity() {
  const styles = useStyles();
  const [left, setLeft] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [ticket, setTicket] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<"codes" | "phone" | null>(null);
  const [error, setError] = useState("");

  const onError = useCallback(async (e: any) => {
    if (e instanceof ApiError && e.status === 401) {
      await setAdminToken(null);
      return router.replace("/admin/login");
    }
    setError(e.message);
  }, []);

  const load = useCallback(
    () => api<{ recovery_codes_left: number }>("/admin/me", { auth: "admin" }).then((d) => setLeft(d.recovery_codes_left)).catch(onError),
    [onError],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function act(kind: "codes" | "phone") {
    if (!codeReady(code, recovery)) return setError(codeMissing(recovery));
    setBusy(kind);
    setError("");
    try {
      if (kind === "codes") {
        setCodes((await api("/admin/2fa/recovery-codes", { method: "POST", auth: "admin", body: { code } })).recovery_codes);
      } else {
        setTicket((await api("/admin/2fa/change-phone", { method: "POST", auth: "admin", body: { code } })).ticket);
      }
    } catch (e) {
      await onError(e);
    } finally {
      setCode("");
      setBusy(null);
    }
  }

  if (codes) return <RecoveryCodesStep codes={codes} onDone={() => router.dismissTo("/admin")} />;
  if (ticket) {
    return (
      <SetupStep
        ticket={ticket}
        onDone={async (s, c) => {
          await setAdminToken(s.token);
          setCodes(c);
        }}
        onRestart={(message) => {
          setTicket(null);
          setError(message);
        }}
      />
    );
  }

  return (
    <View style={styles.root} testID="admin-security-screen">
      <TopBar testID="admin-security-topbar" />
      <ShortPage contentStyle={styles.content}>
        <Text style={styles.kicker}>PANNELLO</Text>
        <Text {...h1} style={styles.title}>Telefono e codici di riserva</Text>
        {left === null ? null : (
          <Text style={styles.body} testID="admin-security-left">
            {left === 0 ? "Non hai più codici di riserva: creane di nuovi." : left === 1 ? "Ti resta 1 codice di riserva." : `Ti restano ${left} codici di riserva.`}
          </Text>
        )}
        <Text style={styles.body}>
          Per cambiare qualcosa scrivi un codice {recovery ? "di riserva" : "nuovo dell'app"}. Quando crei nuovi codici di riserva, quelli vecchi non valgono più.
        </Text>
        <CodeField value={code} onChange={setCode} onSubmit={() => {}} recovery={recovery} />
        <ErrorText testID="admin-security-error" message={error} />
      </ShortPage>
      <Footer plain>
        <PrimaryButton testID="admin-security-codes" label="Crea nuovi codici di riserva" disabled={busy !== null} loading={busy === "codes"} onPress={() => act("codes")} />
        <PrimaryButton testID="admin-security-phone" label="Collega un telefono nuovo" variant="ghost" disabled={busy !== null} loading={busy === "phone"} onPress={() => act("phone")} />
        <PrimaryButton
          testID="admin-security-switch"
          label={recovery ? "Ho il telefono: uso l'app" : "Non ho più il vecchio telefono"}
          variant="link"
          onPress={() => {
            setRecovery(!recovery);
            setCode("");
          }}
        />
      </Footer>
    </View>
  );
}
