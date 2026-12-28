// Step 8: il profilo dello psicologo: stato della verifica, modifica, pausa, uscita.
import Feather from "@react-native-vector-icons/feather";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { h1, h2 } from "@/src/a11y";
import { ApiError, api, setPsyToken } from "@/src/api";
import { useMissing } from "@/src/components/missing";
import {
  Field,
  PsyOptions,
  PsyProfile,
  PsyProfileForm,
  profileBody,
  profileFromApi,
  profileProblems,
  useStyles as useFormStyles,
} from "@/src/components/psy-profile-form";
import { usePsyScreenStyles as useScreenStyles } from "@/src/components/psy-screen-styles";
import { LoadScreen, retryable } from "@/src/components/load-screen";
import { Toggle } from "@/src/components/toggle";
import { ErrorText, Footer, PrimaryButton, TopBar } from "@/src/components/ui";
import { forgetPush } from "@/src/notifications";
import { fontSize, fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Me = { psychotherapist: boolean; psychotherapist_verified: boolean; albo_number: string; albo_region: string; email: string; albo_verified: boolean; active: boolean; name: string };

function PsyProfileScreen() {
  const styles = useScreenStyles();
  const own = useStyles();
  const form = useFormStyles();
  const { colors } = useTheme();
  const [options, setOptions] = useState<PsyOptions | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [profile, setProfile] = useState<PsyProfile | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [changingPw, setChangingPw] = useState(false);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwNotice, setPwNotice] = useState("");
  const [pwError, setPwError] = useState("");
  // Step 12: cancellazione dell'account
  const [confirmVerify, setConfirmVerify] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");
  const [deleteError, setDeleteError] = useState("");

  async function logout() {
    await forgetPush("psy"); // questo telefono non riceve più gli avvisi dell'account
    await setPsyToken(null);
    router.replace("/psy/login");
  }

  useEffect(() => {
    (async () => {
      try {
        const [o, d] = await Promise.all([api<PsyOptions>("/psy/options"), api<any>("/psy/me", { auth: "psy" })]);
        setOptions(o);
        setMe(d);
        setProfile(profileFromApi(d));
      } catch (e: any) {
        if (e instanceof ApiError && e.status === 401) return logout();
        setError(e.message);
      }
    })();
  }, []);

  const missing = useMissing(profile ? profileProblems(profile) : []);

  async function patch(body: object, okMsg: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const d = await api<any>("/psy/me", { method: "PATCH", auth: "psy", body });
      setMe(d);
      setProfile(profileFromApi(d));
      setDirty(false);
      setConfirmVerify(false);
      setNotice(okMsg);
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) return logout();
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function closePassword() {
    setChangingPw(false);
    setCurrentPw("");
    setNewPw("");
    setPwError("");
  }

  async function changePassword() {
    if (!currentPw) return setPwError("Scrivi la password attuale.");
    if (newPw.length < options!.min_password) return setPwError(`La nuova password deve avere almeno ${options!.min_password} caratteri.`);
    setBusy(true);
    setPwError("");
    try {
      const r = await api<{ token: string }>("/psy/me/password", { method: "POST", auth: "psy", body: { current: currentPw, new: newPw } });
      await setPsyToken(r.token); // il token di prima non vale più, nemmeno qui
      closePassword();
      setPwNotice("Password cambiata. Gli altri dispositivi sono stati scollegati.");
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) return logout();
      setPwError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeAccount() {
    if (!password) return setDeleteError("Per conferma scrivi la tua password.");
    setBusy(true);
    setDeleteError("");
    try {
      await api("/psy/me/delete", { method: "POST", auth: "psy", body: { password } });
      await setPsyToken(null);
      if (router.canDismiss()) router.dismissAll();
      router.replace("/");
    } catch (e: any) {
      setDeleteError(e.message);
      setBusy(false);
    }
  }

  if (!options || !me || !profile) {
    return <LoadScreen testID="psy-profile" error={error} />;
  }

  // Stessa regola del server (psy.update_me): la verifica vale per quel nome e quell'iscrizione
  const plain = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
  const needsCheck =
    plain(profile.name) !== plain(me.name) ||
    plain(profile.albo_number) !== plain(me.albo_number) ||
    profile.albo_region !== me.albo_region;
  const save = () => patch(profileBody(profile), "Modifiche salvate.");

  const status = !me.albo_verified
    ? { icon: "clock" as const, title: "Profilo in verifica", text: "Stiamo controllando la tua iscrizione all'Albo. Finché non è verificata non ti proponiamo alle persone." }
    : !me.active
      ? { icon: "pause-circle" as const, title: "Profilo in pausa", text: "Non ti proponiamo a nuove persone finché non lo riattivi." }
      : { icon: "check-circle" as const, title: "Profilo verificato e attivo", text: "Ti proponiamo alle persone i cui temi corrispondono ai tuoi." };

  return (
    <View style={styles.root} testID="psy-profile-screen">
      <TopBar testID="psy-profile-topbar" />
      <KeyboardAwareScrollView {...missing.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={96}>
        <Text style={styles.kicker}>AREA PSICOLOGI</Text>
        <Text {...h1} style={styles.title}>Il mio profilo</Text>
        <Text style={styles.body}>{me.email}</Text>

        <View style={[own.status, !me.albo_verified && own.statusPending]} testID="psy-profile-status">
          <Feather name={status.icon} size={22} color={colors.onBrandTertiary} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={own.statusTitle}>{status.title}</Text>
            <Text style={own.statusText}>{status.text}</Text>
            {me.psychotherapist ? (
              <Text style={own.statusText} testID="psy-psychotherapist-status">
                {me.psychotherapist_verified ? "Psicoterapeuta: verificato, le persone lo vedono." : "Psicoterapeuta: da verificare, le persone non lo vedono ancora."}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={own.pauseRow}>
          <Text style={[own.statusTitle, { flex: 1 }]}>Ricevo nuove persone</Text>
          <Toggle testID="psy-active-switch" label="Ricevo nuove persone" value={me.active} disabled={busy} onChange={(v) => patch({ active: v }, v ? "Profilo riattivato." : "Profilo in pausa.")} />
        </View>

        <PsyProfileForm
          value={profile}
          onChange={(p) => {
            setProfile(p);
            setDirty(true);
            setConfirmVerify(false);
            setNotice("");
          }}
          options={options}
          missing={missing}
        />
        <Text style={own.hint}>Se cambi nome, numero o Ordine dell&apos;Albo, il profilo torna in verifica.</Text>
        <Pressable testID="psy-profile-studio-link" accessibilityRole="link" onPress={() => router.push("/psy/studio")} style={styles.link}>
          <Text style={styles.linkText}>Dati dello studio per il consenso informato</Text>
        </Pressable>
        <Pressable testID="psy-profile-requests-link" accessibilityRole="link" onPress={() => (router.canGoBack() ? router.back() : router.replace("/psy/requests"))} style={styles.link}>
          <Text style={styles.linkText}>Vai alle richieste</Text>
        </Pressable>
        <Pressable testID="psy-logout-button" accessibilityRole="button" onPress={logout} style={styles.link}>
          <Text style={styles.linkText}>Esci</Text>
        </Pressable>

        <View style={own.box} testID="psy-password-box">
          <Text {...h2} style={own.statusTitle}>Cambia password</Text>
          {changingPw ? (
            <View style={{ gap: spacing.sm }}>
              <Text style={own.statusText}>Verrai scollegato dagli altri dispositivi. Su questo resti dentro.</Text>
              <Field label="Password attuale">
                <TextInput
                  testID="psy-password-current-input"
                  value={currentPw}
                  onChangeText={setCurrentPw}
                  secureTextEntry
                  autoComplete="current-password"
                  style={form.input}
                />
              </Field>
              <Field label={`Nuova password (almeno ${options.min_password} caratteri)`}>
                <TextInput testID="psy-password-new-input" value={newPw} onChangeText={setNewPw} secureTextEntry autoComplete="new-password" style={form.input} />
              </Field>
              <ErrorText testID="psy-password-error" message={pwError} />
              <PrimaryButton
                testID="psy-password-save-button"
                label="Salva la nuova password"
                loading={busy}
                onPress={changePassword}
              />
              <PrimaryButton testID="psy-password-cancel-button" label="Annulla" variant="ghost" onPress={closePassword} />
            </View>
          ) : (
            <PrimaryButton
              testID="psy-password-button"
              label="Cambia password"
              variant="ghost"
              onPress={() => {
                setPwNotice("");
                setChangingPw(true);
              }}
            />
          )}
          {pwNotice ? (
            <Text style={own.notice} testID="psy-password-notice">
              {pwNotice}
            </Text>
          ) : null}
        </View>

        <View style={own.danger} testID="psy-delete-box">
          <Text {...h2} style={own.statusTitle}>Cancella il mio account</Text>
          <Text style={own.statusText}>
            Cancelliamo il profilo e le chat. Le persone che ti hanno scelto potranno scegliere un altro professionista. Prima
            scarica i consensi firmati: devi conservarli tu per 5 anni, e dopo non potremo recuperare nulla.
          </Text>
          {deleting ? (
            <View style={{ gap: spacing.sm }}>
              <Field label="La tua password, per conferma">
                <TextInput
                  testID="psy-delete-password-input"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoComplete="current-password"
                  style={form.input}
                />
              </Field>
              <ErrorText testID="psy-delete-error" message={deleteError} />
              <PrimaryButton testID="psy-delete-confirm-button" label="Cancella definitivamente" loading={busy} onPress={removeAccount} />
              <PrimaryButton testID="psy-delete-cancel-button" label="Annulla" variant="ghost" onPress={() => {
                setDeleting(false);
                setDeleteError("");
              }} />
            </View>
          ) : (
            <PrimaryButton testID="psy-delete-button" label="Cancella il mio account" variant="ghost" onPress={() => setDeleting(true)} />
          )}
        </View>
      </KeyboardAwareScrollView>
      <Footer>
        {notice ? (
          <Text style={own.notice} testID="psy-profile-notice">
            {notice}
          </Text>
        ) : null}
        <ErrorText testID="psy-profile-error" message={error} />
        {confirmVerify ? (
          <View style={{ gap: spacing.sm }} testID="psy-verify-confirm">
            <Text style={own.statusText}>
              Hai cambiato il nome o i dati dell&apos;Albo: il profilo torna in verifica. Finché non lo riapproviamo non ricevi richieste, non
              apri le chat e chi ti ha scelto può scegliere un altro psicologo.
            </Text>
            <PrimaryButton testID="psy-verify-confirm-button" label="Salva e torna in verifica" loading={busy} onPress={save} />
            <PrimaryButton testID="psy-verify-cancel-button" label="Annulla" variant="ghost" onPress={() => setConfirmVerify(false)} />
          </View>
        ) : (
          <PrimaryButton
            testID="psy-profile-save-button"
            label="Salva le modifiche"
            loading={busy}
            onPress={() => (dirty ? missing.check() && (me.albo_verified && needsCheck ? setConfirmVerify(true) : save()) : setNotice("Non ci sono modifiche da salvare."))}
          />
        )}
      </Footer>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  status: { flexDirection: "row", gap: spacing.md, padding: spacing.lg, borderRadius: radius.md, backgroundColor: c.brandTertiary },
  statusPending: { backgroundColor: c.surfaceTertiary },
  statusTitle: { fontFamily: fonts.text, fontSize: fontSize.lg, fontWeight: "700", color: c.onSurface },
  statusText: { fontFamily: fonts.text, fontSize: fontSize.base, lineHeight: 20, color: c.muted },
  pauseRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  hint: { fontFamily: fonts.text, fontSize: fontSize.sm, color: c.muted },
  box: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, marginTop: spacing.md },
  danger: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: c.error, marginTop: spacing.md },
  notice: { fontFamily: fonts.text, fontSize: fontSize.base, fontWeight: "600", color: c.brandPrimary },
}));

export default retryable(PsyProfileScreen);
