"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ChevronDown, ChevronUp, Database, Download, Eye, EyeOff, Loader2, Play, Plus, Search, Trash2, Upload, X,
} from "lucide-react";
import { clsx } from "clsx";
import {
  DATASOURCE_SECRET_REDACTED, createDatasource, fetchDatasourceSchema, getGoogleSheetsTemplate, listConfigKeys,
  listServiceIdentities, probeDatasource, tryDatasourceOperation, updateDatasource, uploadDatasourceSchema,
  type DataSourceAuth, type DataSourceAuthWrite, type DataSourceDefinition, type DataSourceKind,
  type DataSourceOperation, type DataSourceParamSpec, type DiscoveredSchema, type GoogleSheetsTemplate,
  type SchemaImportResult, type ServiceIdentitiesResponse, type TryOperationDestructivePlan,
} from "@/lib/api";
import { methodLevel } from "@/lib/datasourceRisk";
import { CodeEditor } from "./CodeEditor";
import { DescriptionField } from "./DescriptionField";
import { dsFieldCls, dsFieldMonoCls } from "./fieldStyles";
import { GoogleSheetsPanel } from "./GoogleSheetsPanel";
import { MethodBadge } from "./MethodBadge";
import { ResourceEditorFrame, type EditorSurface } from "./ResourceEditorFrame";
import { ResourceGrants } from "./ResourceGrants";
import { SheetBindingsPanel } from "./SheetBindingsPanel";
import { DatasourceClusterField } from "./DatasourceClusterField";
import { useUnsavedChanges } from "./shell/unsavedChanges";
import { AccessSection, canEdit, useVisibilityDraft } from "./Visibility";

// ─── Datasource modal ─────────────────────────────────────────────────────────

type CheckState = "idle" | "checking" | "ok" | "warn" | "fail";

function StatusDot({ state, title }: { state: CheckState; title?: string }) {
  return (
    <span
      title={title}
      className={clsx(
        "inline-block w-2 h-2 rounded-full shrink-0",
        state === "idle" && "bg-slate-600",
        state === "checking" && "bg-amber-400 animate-pulse",
        state === "ok" && "bg-emerald-400",
        state === "warn" && "bg-amber-400",
        state === "fail" && "bg-red-500",
      )}
    />
  );
}

type DsAuthType = DataSourceAuth["type"];

/**
 * The second half of a destructive try run.
 *
 * The backend refuses the first call and hands back what the operation would
 * have deleted. This is where that lands: the row count large enough to read
 * without meaning to, a sample of the targets, and a confirm button that
 * spells the number out rather than saying "OK". Confirming is recorded as an
 * approval against the operator's own name.
 */
function TryRunDeleteConfirm({ plan, busy, onConfirm, onCancel }: {
  plan: TryOperationDestructivePlan;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const rows = plan.affected_rows === 1
    ? "1 row"
    : `${plan.affected_rows.toLocaleString()} rows`;
  const sample = plan.affected_sample.slice(0, 5);
  const hidden = plan.affected_rows - sample.length;

  return (
    <div className="rounded-md border border-red-800 bg-red-950/30 px-2.5 py-2 space-y-2">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-red-300">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        Running this deletes {rows}.
      </p>
      {sample.length > 0 && (
        <ul className="font-mono text-[10px] text-slate-300 space-y-0.5">
          {sample.map((item, i) => <li key={i} className="truncate">{item}</li>)}
          {hidden > 0 && (
            <li className="text-slate-500">…and {hidden.toLocaleString()} more</li>
          )}
        </ul>
      )}
      <p className="text-[10px] text-slate-500">
        This is a real call against the live API. Your confirmation is recorded
        in the approvals log.
      </p>
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="px-2 py-1 rounded-md bg-red-800 hover:bg-red-700 text-white text-[11px] font-semibold disabled:opacity-50 transition-colors"
        >
          {busy ? "Deleting…" : `Delete ${rows}`}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold disabled:opacity-50 transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

interface OpDraft {
  /** The stored operation: what the form does not show (paging, retries, fixed query arguments) is saved from it. */
  stored?: DataSourceOperation;
  name: string;
  method: string;
  /**
   * Whether this operation needs an approval before it runs — `null` leaves
   * that to the HTTP verb, which is the right default for almost every
   * operation and the reason this is tri-state rather than a checkbox.
   */
  destructive: boolean | null;
  path: string;
  query: string;
  variablesText: string;
  params: DataSourceParamSpec[];
  responseSchemaText: string;
  mapping: string;
}

/** An operation of an imported specification also has a `summary`, for the pick-list only. */
function opToDraft({ summary: _summary, ...op }: DataSourceOperation & { summary?: string | null }): OpDraft {
  return {
    stored: op,
    name: op.name,
    method: op.method || "GET",
    destructive: op.destructive ?? null,
    path: op.path ?? "",
    query: op.query ?? "",
    variablesText: op.variables ? JSON.stringify(op.variables, null, 2) : "",
    params: op.params ?? [],
    responseSchemaText: op.response_schema ? JSON.stringify(op.response_schema, null, 2) : "",
    mapping: op.mapping ?? "",
  };
}

function draftToOp(d: OpDraft, kind: "http" | "graphql"): DataSourceOperation {
  let responseSchema: Record<string, unknown> | null = null;
  if (d.responseSchemaText.trim()) {
    try {
      responseSchema = JSON.parse(d.responseSchemaText);
    } catch {
      throw new Error(`Operation "${d.name}": API output is not valid JSON`);
    }
  }
  let variables: Record<string, unknown> | null = null;
  if (kind === "graphql" && d.variablesText.trim()) {
    try {
      variables = JSON.parse(d.variablesText);
    } catch {
      throw new Error(`Operation "${d.name}": variables is not valid JSON`);
    }
  }
  return {
    ...d.stored,
    name: d.name.trim(),
    method: d.method,
    destructive: d.destructive,
    path: kind === "http" ? d.path.trim() || null : null,
    query: kind === "graphql" ? d.query.trim() || null : null,
    variables,
    params: d.params.filter((p) => p.name.trim()),
    response_schema: responseSchema,
    mapping: d.mapping.trim() || null,
  };
}

/**
 * "Google Sheets" is a preset, not a fourth `kind`: the backend stores it as an
 * ordinary `http` source whose auth type is `google`. So the Kind dropdown
 * offers it, and `authType === "google"` is what the editor keys off.
 */
type DsEditorKind = DataSourceKind | "google_sheets";

const GOOGLE_SHEETS_SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
];

/**
 * The attached spreadsheet and default tab of a stored Google Sheets source.
 *
 * They live as `default` values on the `spreadsheet_id` and `range` params
 * rather than in a field of their own, because that is the form in which they
 * are actually *useful*: an agent calling `get_values` then does not have to
 * be told the file id, and a bare tab name ("Sheet1") is already a valid A1
 * range meaning the whole tab.
 */
function googleDefaults(ops: OpDraft[]): { spreadsheetId: string; tab: string } {
  const find = (param: string) => {
    for (const op of ops) {
      const spec = op.params.find((p) => p.name === param);
      if (spec && typeof spec.default === "string" && spec.default) return spec.default;
    }
    return "";
  };
  return { spreadsheetId: find("spreadsheet_id"), tab: find("range") };
}

/** Write the attached spreadsheet / tab back onto the operations that take them. */
function withGoogleDefaults(
  ops: DataSourceOperation[], spreadsheetId: string, tab: string,
): DataSourceOperation[] {
  const defaults: Record<string, string> = {};
  if (spreadsheetId) defaults.spreadsheet_id = spreadsheetId;
  if (tab) defaults.range = tab;
  if (Object.keys(defaults).length === 0) return ops;
  return ops.map((op) => ({
    ...op,
    params: (op.params ?? []).map((p) =>
      p.name in defaults ? { ...p, default: defaults[p.name] } : p
    ),
  }));
}

function emptyOpDraft(kind: "http" | "graphql"): OpDraft {
  return {
    name: "",
    method: kind === "graphql" ? "POST" : "GET",
    destructive: null,
    path: "",
    query: "",
    variablesText: "",
    params: [],
    responseSchemaText: "",
    mapping: "",
  };
}

function SecretInput({ value, onChange, placeholder }: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={clsx(dsFieldMonoCls, "pr-9")}
      />
      <button
        type="button"
        tabIndex={-1}
        onClick={() => setVisible((v) => !v)}
        title={visible ? "Hide value" : "Show value"}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-sm text-slate-500 hover:text-slate-300 hover:bg-slate-700 transition-colors"
      >
        {visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
}

interface DatasourceModalProps {
  datasource: DataSourceDefinition | null;
  /** Handed the stored source, so a centre-pane host can adopt a fresh id. */
  onSave: (saved: DataSourceDefinition) => void;
  onClose: () => void;
  surface?: EditorSurface;
}

export function DatasourceModal({ datasource, onSave, onClose, surface = "modal" }: DatasourceModalProps) {
  const isEdit = datasource !== null;
  const access = useVisibilityDraft(datasource, !isEdit);
  const readOnly = isEdit && !canEdit(datasource);
  const [id, setId]                   = useState(datasource?.id ?? "");
  const [name, setName]               = useState(datasource?.name ?? "");
  const [description, setDescription] = useState(datasource?.description ?? "");
  const [kind, setKind]               = useState<DataSourceKind>(datasource?.kind ?? "http");
  const [baseUrl, setBaseUrl]         = useState(datasource?.base_url ?? "");
  const [cluster, setCluster]         = useState(datasource?.cluster ?? "");

  const opKind: "http" | "graphql" = kind === "graphql" ? "graphql" : "http";

  const initialAuth = datasource?.auth ?? null;
  const initialAuthType: DsAuthType = initialAuth?.type ?? "none";
  const [authType, setAuthType]       = useState<DsAuthType>(initialAuthType);
  // Secret values. The backend stores them and returns "********" when
  // reading, so in edit mode these start empty and empty = keep the stored
  // secret (the redaction placeholder is sent back to preserve it).
  const [token, setToken]             = useState("");
  const [username, setUsername]       = useState(initialAuth?.type === "basic" ? initialAuth.username : "");
  const [password, setPassword]       = useState("");
  const [headerName, setHeaderName]   = useState(initialAuth?.type === "header" ? initialAuth.header_name : "");
  const [headerValue, setHeaderValue] = useState("");

  // Query-string auth (`?key=<secret>`). The secret normally comes from a
  // Secret Manager reference or a backend config key — names the backend
  // returns as stored, so an edit starts on what is saved, and an untouched
  // block is left out of the update (the backend keeps it, binding included).
  const initialQuery = initialAuth?.type === "query" ? initialAuth : null;
  const initialQuerySource: "secret_ref" | "config" | "manual" =
    initialQuery?.secret_ref ? "secret_ref" : initialQuery?.from_config ? "config" : isEdit && initialQuery ? "manual" : "secret_ref";
  const [queryParamName, setQueryParamName] = useState(initialQuery?.param_name ?? "key");
  const [querySource, setQuerySource] = useState<"secret_ref" | "config" | "manual">(initialQuerySource);
  const [querySecretRef, setQuerySecretRef] = useState(initialQuery?.secret_ref ?? "");
  const [queryConfigKey, setQueryConfigKey] = useState(initialQuery?.from_config ?? "");
  const [queryValue, setQueryValue] = useState("");
  /** True when nothing about a stored query auth block was changed. */
  const queryUntouched =
    !!initialQuery &&
    queryParamName.trim() === initialQuery.param_name &&
    querySource === initialQuerySource &&
    querySecretRef.trim() === (initialQuery.secret_ref ?? "") &&
    queryConfigKey === (initialQuery.from_config ?? "") &&
    !queryValue.trim();

  // Bearer tokens may come from a backend config key instead of being pasted:
  // the UI only ever sees the key name, the backend resolves it to the value on
  // save. Stored definitions never say which key was used, so edit mode starts
  // on "keep" and switching to "config" is an explicit re-selection.
  const [tokenSource, setTokenSource] = useState<"config" | "manual">(isEdit ? "manual" : "config");
  const [tokenConfigKey, setTokenConfigKey] = useState("");
  const [configKeys, setConfigKeys] = useState<string[]>([]);
  const [configKeysLoaded, setConfigKeysLoaded] = useState(false);
  useEffect(() => {
    listConfigKeys()
      .then((keys) => { setConfigKeys(keys); setConfigKeysLoaded(true); })
      .catch(() => { setConfigKeys([]); setConfigKeysLoaded(true); });
  }, []);
  // Nothing to pick from → paste mode is the only usable option.
  useEffect(() => {
    if (configKeysLoaded && configKeys.length === 0) setTokenSource("manual");
  }, [configKeysLoaded, configKeys.length]);

  // Outbound identities the backend can mint tokens for. A deployment may have
  // several (one per service it calls), so which one to use is a choice.
  const [identities, setIdentities] = useState<ServiceIdentitiesResponse | null>(null);
  const [identitiesLoaded, setIdentitiesLoaded] = useState(false);
  const [serviceIdentityName, setServiceIdentityName] = useState(
    initialAuth?.type === "service_identity" ? initialAuth.identity ?? "" : ""
  );
  useEffect(() => {
    listServiceIdentities()
      .then((r) => { setIdentities(r); setIdentitiesLoaded(true); })
      .catch(() => { setIdentities(null); setIdentitiesLoaded(true); });
  }, []);

  const usableIdentities = (identities?.identities ?? []).filter((i) => i.configured);
  /** Whether picking `service_identity` at all can work on this backend. */
  const serviceIdentityAvailable = usableIdentities.length > 0;
  /** The identity a save would actually use — explicit pick, else the backend default. */
  const effectiveIdentityName =
    serviceIdentityName || identities?.default_identity || (usableIdentities.length === 1 ? usableIdentities[0].name : "");
  const effectiveIdentity = usableIdentities.find((i) => i.name === effectiveIdentityName) ?? null;
  // Several identities and no backend default: leaving it unset would make the
  // backend refuse the call rather than guess, so the pick is required here.
  const identityChoiceRequired =
    authType === "service_identity" && serviceIdentityAvailable && !effectiveIdentity;

  /** True when the bearer token is taken from a backend config key. */
  const usesConfigToken = authType === "bearer" && tokenSource === "config" && !!tokenConfigKey;

  /**
   * The auth block to send, or null for "no credentials to send".
   *
   * `mode: "save"` keeps stored secrets alive: in edit mode an untouched secret
   * field is sent as the redaction placeholder, which the backend resolves back
   * to the stored value. `mode: "probe"` never invents a secret — a field the
   * user has not filled in yields null, so the probe runs unauthenticated and
   * reports "not verified" instead of a false rejection.
   */
  function buildAuth(mode: "save" | "probe"): DataSourceAuthWrite | null {
    const keep = (v: string) =>
      v || (mode === "save" && isEdit && authType === initialAuthType ? DATASOURCE_SECRET_REDACTED : "");
    if (authType === "bearer") {
      if (usesConfigToken) return { type: "bearer", from_config: tokenConfigKey };
      const t = keep(token.trim());
      return t ? { type: "bearer", token: t } : null;
    }
    if (authType === "basic") {
      const p = keep(password);
      return username.trim() && p ? { type: "basic", username: username.trim(), password: p } : null;
    }
    if (authType === "header") {
      const v = keep(headerValue.trim());
      return headerName.trim() && v ? { type: "header", header_name: headerName.trim(), value: v } : null;
    }
    if (authType === "query") {
      // The probe never sends a query-string secret, so there is nothing to check.
      if (mode === "probe") return null;
      const paramName = queryParamName.trim();
      if (!paramName) return null;
      // Unchanged stored block: the placeholder makes the backend keep it as is.
      if (isEdit && queryUntouched) return { type: "query", param_name: paramName, value: DATASOURCE_SECRET_REDACTED };
      if (querySource === "secret_ref") {
        const ref = querySecretRef.trim();
        return ref ? { type: "query", param_name: paramName, secret_ref: ref } : null;
      }
      if (querySource === "config") {
        return queryConfigKey ? { type: "query", param_name: paramName, from_config: queryConfigKey } : null;
      }
      const v = keep(queryValue.trim());
      return v ? { type: "query", param_name: paramName, value: v } : null;
    }
    // No secret to collect — the backend mints the token per request. Send the
    // name only when one is picked, so the backend's default keeps applying.
    if (authType === "service_identity") {
      return serviceIdentityName
        ? { type: "service_identity", identity: serviceIdentityName }
        : { type: "service_identity" };
    }
    // Likewise for Google: no secret, and `impersonate_subject` is left out on
    // purpose — the backend resolves it from GOOGLE_IMPERSONATE_SA and refuses
    // a block that names anything else.
    if (authType === "google") {
      return { type: "google", scopes: GOOGLE_SHEETS_SCOPES };
    }
    return mode === "save" ? { type: "none" } : null;
  }

  const [urlStatus, setUrlStatus]   = useState<CheckState>("idle");
  const [urlHint, setUrlHint]       = useState("");
  const [authStatus, setAuthStatus] = useState<CheckState>("idle");
  const [authHint, setAuthHint]     = useState("");

  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered]   = useState<DiscoveredSchema | null>(null);

  const [ops, setOps]       = useState<OpDraft[]>((datasource?.operations ?? []).map(opToDraft));
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState<string | null>(null);

  // ── Google Sheets preset ─────────────────────────────────────────────────
  // `google` auth carries no secret and no choice to make, so selecting it is
  // the whole configuration; what still has to be attached is a spreadsheet,
  // which the panel below does.
  const isGoogleSheets = authType === "google";
  const [googleTemplate, setGoogleTemplate] = useState<GoogleSheetsTemplate | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const initialGoogle = useMemo(
    () => googleDefaults((datasource?.operations ?? []).map(opToDraft)),
    [datasource],
  );
  const [spreadsheetId, setSpreadsheetId] = useState(initialGoogle.spreadsheetId);
  const [sheetTab, setSheetTab]           = useState(initialGoogle.tab);

  /** Fetch the backend's Sheets template, once, and adopt what is still blank. */
  const loadGoogleTemplate = useCallback(async (fillOperations: boolean) => {
    setGoogleError(null);
    try {
      const template = await getGoogleSheetsTemplate();
      setGoogleTemplate(template);
      if (!template.service_account) {
        setGoogleError(
          "This backend has no Google service account configured (GOOGLE_IMPERSONATE_SA), "
          + "so a Google Sheets source cannot reach anything yet."
        );
      }
      // The operation templates are the backend's, never retyped here — but an
      // existing source's own operations are never overwritten.
      if (fillOperations) {
        setBaseUrl((prev) => prev.trim() || template.base_url);
        setName((prev) => prev.trim() || template.name);
        setDescription((prev) => prev.trim() || template.description);
        setOps((prev) => (prev.length === 0 ? template.operations.map(opToDraft) : prev));
      }
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : "Could not read the Google Sheets template");
    }
  }, []);

  // Edit mode: load the template for its `service_account` (the address the
  // panel tells the user to share with) without touching the stored operations.
  useEffect(() => {
    if (isGoogleSheets && googleTemplate === null) loadGoogleTemplate(false);
  }, [isGoogleSheets, googleTemplate, loadGoogleTemplate]);

  // ── specification import ─────────────────────────────────────────────────
  // Nothing about the base URL implies where the schema lives, so the schema
  // location is stated: a URL to fetch through the backend, or an uploaded
  // file. The result is a pick-list — only checked operations reach the draft.
  const [schemaUrl, setSchemaUrl]         = useState("");
  const [schemaBusy, setSchemaBusy]       = useState<"url" | "file" | null>(null);
  const [schemaError, setSchemaError]     = useState<string | null>(null);
  const [imported, setImported]           = useState<SchemaImportResult | null>(null);
  const [picked, setPicked]               = useState<Set<string>>(new Set());
  const [opFilter, setOpFilter]           = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  function receiveImport(result: SchemaImportResult) {
    setImported(result);
    setOpFilter("");
    // Pre-check nothing: a 300-endpoint API would otherwise arrive wholesale.
    setPicked(new Set());
    setSchemaError(
      result.operations.length === 0
        ? "The specification parsed, but declares no operations"
        : null,
    );
    // A declared base URL is better than a hand-typed one, but never overwrite
    // what the user already put there.
    if (result.base_url && !baseUrl.trim()) setBaseUrl(result.base_url);
    if (result.kind === "graphql" && kind !== "graphql") setKind("graphql");
  }

  async function handleFetchSchema() {
    const url = schemaUrl.trim();
    if (!url) return;
    setSchemaBusy("url");
    setSchemaError(null);
    try {
      receiveImport(
        await fetchDatasourceSchema({ schema_url: url, kind: opKind, auth: buildAuth("probe") }),
      );
    } catch (err) {
      setImported(null);
      setSchemaError(err instanceof Error ? err.message : "Could not read the schema");
    } finally {
      setSchemaBusy(null);
    }
  }

  async function handleUploadSchema(file: File) {
    setSchemaBusy("file");
    setSchemaError(null);
    try {
      receiveImport(await uploadDatasourceSchema(file, opKind));
    } catch (err) {
      setImported(null);
      setSchemaError(err instanceof Error ? err.message : "Could not read the file");
    } finally {
      setSchemaBusy(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  /** Operations already in the draft — shown as added rather than offered again. */
  const draftOpNames = useMemo(
    () => new Set(ops.map((o) => o.name.trim()).filter(Boolean)),
    [ops],
  );

  const visibleImported = useMemo(() => {
    const all = imported?.operations ?? [];
    const needle = opFilter.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((op) =>
      [op.name, op.method, op.path ?? "", op.query ?? "", op.summary ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [imported, opFilter]);

  const togglePicked = (name: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  function addPickedOperations() {
    const chosen = (imported?.operations ?? []).filter(
      (op) => picked.has(op.name) && !draftOpNames.has(op.name),
    );
    if (chosen.length === 0) return;
    setOps((prev) => [...prev, ...chosen.map(opToDraft)]);
    setPicked(new Set());
  }

  // ── live connectivity check + schema discovery ───────────────────────────
  const checkSeq = useRef(0);

  useEffect(() => {
    const url = baseUrl.trim();
    // A `google` source is not probed: googleapis.com answers 404 to a bare
    // GET on its root, and minting an impersonated token to learn that is
    // pointless — whether it *works* is per-document, which is what the
    // spreadsheet panel's Verify actually checks.
    if (authType === "google" || !/^https?:\/\//.test(url)) {
      setUrlStatus("idle"); setUrlHint("");
      setAuthStatus("idle"); setAuthHint("");
      setDiscovered(null); setDiscovering(false);
      return;
    }
    const seq = ++checkSeq.current;
    const timer = setTimeout(async () => {
      // Auth block for the probe — only when the secret is actually available
      // (pasted, or named via a config key); otherwise probe unauthenticated
      // and the auth check is skipped.
      const probeAuth = buildAuth("probe");

      setUrlStatus("checking"); setUrlHint("");
      setAuthStatus(authType === "none" ? "idle" : "checking"); setAuthHint("");
      // The probe only introspects GraphQL endpoints: for those the base URL is
      // itself the schema endpoint. REST schemas are imported explicitly.
      setDiscovered(null); setDiscovering(kind === "graphql");

      let result;
      try {
        result = await probeDatasource({ base_url: url, kind: opKind, auth: probeAuth });
      } catch {
        if (checkSeq.current !== seq) return;
        setDiscovering(false);
        setUrlStatus("fail"); setUrlHint("Probe failed — backend unavailable");
        setAuthStatus("idle"); setAuthHint("");
        return;
      }
      if (checkSeq.current !== seq) return;
      setDiscovering(false);

      if (result.url_status === "unreachable") {
        setUrlStatus("fail"); setUrlHint(result.error || "Server not reachable");
        setAuthStatus("idle"); setAuthHint("");
        return;
      }

      setUrlStatus("ok");
      setUrlHint(result.url_status === "unauthorized" ? "Server reachable (requires authentication)" : "Server reachable");

      if (result.url_status === "unauthorized") {
        setAuthStatus("fail");
        setAuthHint(
          result.error ||
            (authType === "none"
              ? "Server requires authentication"
              : probeAuth
                ? "Credentials rejected (401/403)"
                : "Authentication required — provide the secret to verify")
        );
        return;
      }

      if (result.auth_status === "ok") {
        setAuthStatus("ok"); setAuthHint("Authentication accepted");
      } else if (result.auth_status === "failed") {
        setAuthStatus("fail"); setAuthHint(result.error || "Authentication failed");
      } else {
        // skipped — no auth configured or secrets not (re-)entered.
        setAuthStatus("idle");
        setAuthHint(authType !== "none" && !probeAuth ? "Not verified — provide the secret to check" : "");
      }

      if (result.discovered) {
        const found = result.discovered;
        setDiscovered(found);
        // Auto-fill only when the user hasn't authored any operations yet.
        setOps((prev) => (prev.length === 0 ? found.operations.map(opToDraft) : prev));
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [baseUrl, kind, authType, headerName, token, username, password, headerValue, tokenSource, tokenConfigKey, serviceIdentityName]);

  // ── operations helpers ────────────────────────────────────────────────────
  const setOp = (idx: number, patch: Partial<OpDraft>) =>
    setOps((prev) => prev.map((op, i) => (i === idx ? { ...op, ...patch } : op)));

  // Operations are folded by default — a source with 30 discovered operations
  // is unreadable otherwise. Only the ones explicitly opened (or just added by
  // hand) are expanded; indices shift with the list on removal.
  // Read-only has no way to unfold an operation (the toggles are disabled with
  // the rest of the form), so it opens with every operation shown.
  const [openOps, setOpenOps] = useState<Set<number>>(
    () => new Set(readOnly ? (datasource?.operations ?? []).map((_, i) => i) : []),
  );
  const toggleOp = (idx: number) =>
    setOpenOps((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  const addOp = () => {
    const idx = ops.length;
    setOps((prev) => [...prev, emptyOpDraft(opKind)]);
    setOpenOps((prev) => new Set(prev).add(idx));
  };
  const removeOp = (idx: number) => {
    setOps((prev) => prev.filter((_, i) => i !== idx));
    setOpenOps((prev) => {
      const next = new Set<number>();
      prev.forEach((i) => {
        if (i < idx) next.add(i);
        else if (i > idx) next.add(i - 1);
      });
      return next;
    });
  };
  const setOpParam = (opIdx: number, paramIdx: number, patch: Partial<DataSourceParamSpec>) =>
    setOps((prev) =>
      prev.map((op, i) =>
        i === opIdx
          ? { ...op, params: op.params.map((p, j) => (j === paramIdx ? { ...p, ...patch } : p)) }
          : op
      )
    );

  // ── try-run one operation: fill API output + suggested mapping ────────────
  const [tryingOp, setTryingOp] = useState<number | null>(null);
  const [tryHints, setTryHints] = useState<Record<number, { ok: boolean; msg: string }>>({});
  // A destructive try run comes back refused the first time, carrying the row
  // count it would have deleted. Holding that here is what turns the button
  // into a two-step: the backend previews, the operator reads the number, and
  // only the second call actually deletes anything.
  const [tryConfirm, setTryConfirm] = useState<
    Record<number, TryOperationDestructivePlan | undefined>
  >({});
  // Lets the try-run guard put the cursor in the field it is complaining about.
  const nameInputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  async function handleTryOp(i: number, confirmDestructive = false) {
    const draft = ops[i];
    const opName = draft.name.trim();
    setTryHints((prev) => ({ ...prev, [i]: undefined as never }));
    setTryConfirm((prev) => ({ ...prev, [i]: undefined }));
    if (!opName) {
      setTryHints((prev) => ({ ...prev, [i]: { ok: false, msg: "Fill in the operation name field first" } }));
      nameInputRefs.current[i]?.focus();
      return;
    }
    let operations: DataSourceOperation[];
    try {
      operations = ops.filter((o) => o.name.trim()).map((o) => draftToOp(o, opKind));
    } catch (e) {
      setTryHints((prev) => ({ ...prev, [i]: { ok: false, msg: e instanceof Error ? e.message : String(e) } }));
      return;
    }
    const auth = buildAuth("save");
    setTryingOp(i);
    try {
      const result = await tryDatasourceOperation({
        base_url: baseUrl.trim(),
        kind: opKind,
        auth,
        source_id: isEdit ? datasource!.id : null,
        operations,
        operation: opName,
        confirm_destructive: confirmDestructive,
      });
      if (result.status === "error") {
        setTryHints((prev) => ({ ...prev, [i]: { ok: false, msg: result.error || "Request failed" } }));
        return;
      }
      if (result.status === "confirmation_required" && result.destructive) {
        setTryConfirm((prev) => ({ ...prev, [i]: result.destructive }));
        return;
      }
      setOp(i, {
        responseSchemaText: JSON.stringify(result.api_output, null, 2),
        mapping: result.suggested_mapping ?? draft.mapping,
      });
      setTryHints((prev) => ({
        ...prev,
        [i]: {
          ok: true,
          msg: result.suggested_mapping
            ? "Ran OK — output sampled, mapping suggested by meta-LLM"
            : "Ran OK — output sampled (no mapping suggestion)",
        },
      }));
    } catch (e) {
      setTryHints((prev) => ({ ...prev, [i]: { ok: false, msg: e instanceof Error ? e.message : "Backend unavailable" } }));
    } finally {
      setTryingOp(null);
    }
  }

  // `tokenSource` is left out: it follows the backend's config keys by itself.
  const unsaved = useUnsavedChanges(() => [
    id, name, description, kind, baseUrl, authType, token, username, password, headerName, headerValue,
    queryParamName, querySource, querySecretRef, queryConfigKey, queryValue, tokenConfigKey, serviceIdentityName,
    ops, spreadsheetId, sheetTab, cluster, access.visibility, access.teamId,
  ], !readOnly);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (access.missingTeam) {
      setError("Choose the team this belongs to.");
      return;
    }
    const markSaved = unsaved.capture();
    setSaving(true);
    setError(null);
    try {
      // Empty secret fields in edit mode mean "keep the stored secret": the
      // redaction placeholder is sent and the backend preserves the value.
      // A config key, when chosen, replaces the secret entirely.
      if (identityChoiceRequired) {
        // The backend refuses to guess between identities, so saving this would
        // store a source that fails on its first call.
        setError("Pick which service identity this source should use");
        setSaving(false);
        return;
      }
      const built = buildAuth("save");
      if (authType !== "none" && built === null) {
        // Saving {type: "none"} here would silently drop the chosen auth type.
        setError(
          authType === "bearer" && tokenSource === "config"
            ? "Pick a config key for the bearer token, or switch to pasting it"
            : `Fill in the ${authType} credentials, or set authentication to None`
        );
        setSaving(false);
        return;
      }
      const auth: DataSourceAuthWrite = built ?? { type: "none" };

      // Omit auth entirely when nothing auth-related changed in edit mode —
      // the backend preserves the stored block.
      const authUntouched =
        isEdit &&
        authType === initialAuthType &&
        !usesConfigToken &&
        !token.trim() && !password && !headerValue.trim() &&
        (authType !== "basic" || username.trim() === (initialAuth?.type === "basic" ? initialAuth.username : "")) &&
        (authType !== "header" || headerName.trim() === (initialAuth?.type === "header" ? initialAuth.header_name : "")) &&
        (authType !== "query" || queryUntouched);

      let operations = ops.filter((d) => d.name.trim()).map((d) => draftToOp(d, opKind));
      if (isGoogleSheets) {
        if (!spreadsheetId) {
          // Saving without one stores a source every call has to be told the
          // file id for, and whose access nobody has checked.
          setError("Verify a spreadsheet first — paste its URL and click Verify");
          setSaving(false);
          return;
        }
        operations = withGoogleDefaults(operations, spreadsheetId, sheetTab);
      }

      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        kind,
        base_url: baseUrl.trim(),
        operations,
        // Only when changed: an older backend does not know the field.
        ...(cluster.trim() !== (datasource?.cluster ?? "") && { cluster: cluster.trim() }),
        ...access.payload,
      };
      const stored = isEdit
        ? await updateDatasource(datasource.id, authUntouched ? payload : { ...payload, auth })
        : await createDatasource({ id: id.trim(), ...payload, auth });
      markSaved();
      onSave(stored);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save datasource";
      // A folded operation can be the one that fails validation — unfold them
      // all so the complaint points at something the user can actually see.
      if (msg.startsWith('Operation "')) setOpenOps(new Set(ops.map((_, i) => i)));
      setError(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ResourceEditorFrame
      surface={surface}
      title={isEdit ? "Edit Datasource" : "Create Datasource"}
      subtitle={isEdit ? datasource.id : null}
      icon={<Database className="w-5 h-5 text-cyan-400 shrink-0" />}
      onSubmit={handleSubmit}
      onClose={onClose}
      initialWidth={1200}
      minWidth={420}
      readOnly={readOnly}
      access={
        <>
          <AccessSection resource={datasource} isNew={!isEdit} draft={access} kind="datasource" />
          {isEdit && <ResourceGrants kind="datasource" resource={datasource} />}
        </>
      }
      aside={
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-slate-400">Operations</label>
            <button
              type="button"
              onClick={addOp}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-300 transition-colors"
            >
              <Plus className="w-3 h-3" /> Add operation
            </button>
          </div>
          {ops.length === 0 && (
            <p className="text-[11px] text-slate-500 italic">No operations yet — add one manually or let schema discovery fill them.</p>
          )}
          {ops.map((op, i) => {
            const isOpen = openOps.has(i);
            return (
            <div key={i} className="rounded-lg border border-slate-700 bg-slate-800/40">
              {/* folded header — name only, click to expand */}
              <div className="flex items-center gap-2 px-2 py-1.5">
                <button type="button" onClick={() => toggleOp(i)}
                  className="flex-1 flex items-center gap-2 min-w-0 text-left group"
                  title={isOpen ? "Collapse operation" : "Expand operation"}>
                  {isOpen
                    ? <ChevronUp className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300 shrink-0" />
                    : <ChevronDown className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300 shrink-0" />}
                  <MethodBadge method={op.method} />
                  <span className={clsx(
                    "font-mono text-xs truncate",
                    op.name.trim() ? "text-slate-200" : "text-slate-500 italic font-sans",
                  )}>
                    {op.name.trim() || "unnamed operation"}
                  </span>
                </button>
                <button type="button" onClick={() => removeOp(i)}
                  className="p-1.5 rounded-sm hover:bg-red-900/50 text-slate-500 hover:text-red-300 transition-colors shrink-0" title="Remove operation">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {isOpen && (
              <div className="px-3 pb-3 space-y-2.5">
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1">
                  <label className="text-[10px] text-slate-500">Operation name — how agents and workflow steps refer to it</label>
                  <input
                    ref={(el) => { nameInputRefs.current[i] = el; }}
                    value={op.name} onChange={(e) => setOp(i, { name: e.target.value })}
                    placeholder="list_projects"
                    className={dsFieldMonoCls}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-slate-500">Method</label>
                  <select value={op.method} onChange={(e) => setOp(i, { method: e.target.value })} className={clsx(dsFieldCls, "w-24 text-xs")}>
                    {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-slate-500" title="A gated operation stops mid-run and waits for someone to approve it, showing how many rows it would remove.">
                    Approval
                  </label>
                  <select
                    value={op.destructive === null ? "auto" : op.destructive ? "always" : "never"}
                    onChange={(e) => setOp(i, {
                      destructive: e.target.value === "auto" ? null : e.target.value === "always",
                    })}
                    className={clsx(dsFieldCls, "w-40 text-xs")}
                  >
                    <option value="auto">
                      From method ({methodLevel(op.method) === "delete" ? "gated" : "not gated"})
                    </option>
                    <option value="always">Always require approval</option>
                    <option value="never">Never require approval</option>
                  </select>
                </div>
                <button type="button" onClick={() => handleTryOp(i)} disabled={tryingOp !== null}
                  className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-emerald-400 hover:text-emerald-300 disabled:opacity-50 transition-colors shrink-0"
                  title="Run this request once, fill API output with the sampled response and let the meta-LLM suggest the expected-output mapping">
                  {tryingOp === i ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  Try run
                </button>
              </div>
              {tryHints[i] && (
                <p className={clsx("text-[11px] rounded-md px-2 py-1 border",
                  tryHints[i].ok
                    ? "text-emerald-400 bg-emerald-950/30 border-emerald-900"
                    : "text-red-400 bg-red-950/30 border-red-900")}>
                  {tryHints[i].msg}
                </p>
              )}
              {tryConfirm[i] && (
                <TryRunDeleteConfirm
                  plan={tryConfirm[i]!}
                  busy={tryingOp === i}
                  onConfirm={() => handleTryOp(i, true)}
                  onCancel={() => setTryConfirm((prev) => ({ ...prev, [i]: undefined }))}
                />
              )}

              {kind === "http" ? (
                <div className="space-y-1">
                  <label className="text-[10px] text-slate-500">Request path — templates: {"{params.x}"} and {"{other_op.field}"}</label>
                  <input
                    value={op.path} onChange={(e) => setOp(i, { path: e.target.value })}
                    placeholder="/items/{params.id}?q={params.q}"
                    className={dsFieldMonoCls}
                  />
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <label className="text-[10px] text-slate-500">GraphQL query — templates: {"{params.x}"} and {"{other_op.field}"}</label>
                    <CodeEditor
                      value={op.query} onChange={(query) => setOp(i, { query })}
                      language="graphql"
                      placeholder={"query items($q: String) { items(q: $q) { id name } }"}
                      minHeight={90}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-slate-500">Variables (JSON, values may use templates)</label>
                    <CodeEditor
                      value={op.variablesText} onChange={(variablesText) => setOp(i, { variablesText })}
                      language="json"
                      placeholder={'{"q": "{params.q}"}'}
                      minHeight={72}
                    />
                  </div>
                </>
              )}

              {/* Input params */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] text-slate-500">Request input params</label>
                  <button
                    type="button"
                    onClick={() => setOp(i, { params: [...op.params, { name: "", type: "string", required: true, description: "" }] })}
                    className="text-[10px] text-sky-400 hover:text-sky-300 transition-colors"
                  >
                    + param
                  </button>
                </div>
                {op.params.map((p, j) => (
                  <div key={j} className="flex items-center gap-1.5">
                    <input value={p.name} onChange={(e) => setOpParam(i, j, { name: e.target.value })} placeholder="name" className={clsx(dsFieldMonoCls, "w-28")} />
                    <select value={p.type} onChange={(e) => setOpParam(i, j, { type: e.target.value as DataSourceParamSpec["type"] })} className={clsx(dsFieldCls, "w-24 text-xs")}>
                      {["string", "number", "boolean", "array", "object"].map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <label className="flex items-center gap-1 text-[10px] text-slate-500 shrink-0">
                      <input type="checkbox" checked={p.required} onChange={(e) => setOpParam(i, j, { required: e.target.checked })} className="accent-sky-500" />
                      req
                    </label>
                    <input value={p.description} onChange={(e) => setOpParam(i, j, { description: e.target.value })} placeholder="description" className={clsx(dsFieldCls, "flex-1 text-xs")} />
                    <button type="button" onClick={() => setOp(i, { params: op.params.filter((_, k) => k !== j) })}
                      className="p-1 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-red-300 transition-colors">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <label className="text-[10px] text-slate-500">API output — response schema (JSON, filled from discovered schema)</label>
                <CodeEditor
                  value={op.responseSchemaText} onChange={(responseSchemaText) => setOp(i, { responseSchemaText })}
                  language="json"
                  placeholder={'{"type": "object", "properties": {"items": {"type": "array"}}}'}
                  minHeight={90}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] text-slate-500">Expected output — JMESPath mapping applied to the response; result becomes the step&apos;s output</label>
                <input
                  value={op.mapping} onChange={(e) => setOp(i, { mapping: e.target.value })}
                  placeholder="items[].{id: id, name: name}"
                  className={dsFieldMonoCls}
                />
              </div>
              </div>
              )}
            </div>
            );
          })}
        </div>
      }
      footer={
        <>
          {error && (
            <p className="text-xs text-red-400 bg-red-950/30 border border-red-800 rounded-lg px-3 py-2">{error}</p>
          )}
          {!readOnly && <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose}
              className="px-6 py-2 rounded-lg border border-slate-700 text-slate-400 hover:text-white hover:border-slate-600 text-sm font-medium transition-colors">
              Cancel
            </button>
            <button type="submit"
              disabled={saving || (!isEdit && !id.trim()) || !baseUrl.trim()}
              className="flex items-center justify-center gap-2 px-6 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold transition-colors disabled:opacity-50">
              {saving ? "Saving…" : isEdit ? "Save Changes" : "Create Datasource"}
            </button>
          </div>}
        </>
      }
    >
      {!isEdit && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">ID <span className="text-red-400">*</span></label>
          <input value={id} onChange={(e) => setId(e.target.value)} placeholder="my-datasource" required className={dsFieldCls} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My Datasource" className={dsFieldCls} />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">Kind</label>
          <select
            value={isGoogleSheets ? "google_sheets" : kind}
            onChange={(e) => {
              const picked = e.target.value as DsEditorKind;
              if (picked === "google_sheets") {
                // Stored as an `http` source with `google` auth; the operations
                // and base URL come from the backend's template.
                setKind("http");
                setAuthType("google");
                loadGoogleTemplate(true);
                return;
              }
              setKind(picked);
              if (isGoogleSheets) setAuthType("none");
            }}
            className={dsFieldCls}
          >
            <option value="http">HTTP / REST</option>
            <option value="graphql">GraphQL</option>
            <option value="google_sheets">Google Sheets</option>
          </select>
        </div>
      </div>
      <DescriptionField
        kind="datasource"
        value={description}
        onChange={setDescription}
        placeholder="What does this datasource provide?"
      />

      <DatasourceClusterField datasourceId={datasource?.id} value={cluster} onChange={setCluster} />

      {/* Base URL + reachability */}
      <div className="space-y-1.5">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-400">
          Base URL <span className="text-red-400">*</span>
          <StatusDot state={urlStatus} title={urlHint} />
          {urlHint && (
            <span className={clsx("font-normal", urlStatus === "fail" ? "text-red-400" : "text-slate-500")}>{urlHint}</span>
          )}
        </label>
        <input
          value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="https://api.example.com" required
          className={dsFieldCls}
        />
      </div>

      {/* Authentication */}
      <div className="space-y-1.5">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-400">
          Authentication
          {authType !== "none" && <StatusDot state={authStatus} title={authHint} />}
          {authType !== "none" && authHint && (
            <span className={clsx("font-normal", authStatus === "fail" ? "text-red-400" : authStatus === "warn" ? "text-amber-400" : "text-slate-500")}>
              {authHint}
            </span>
          )}
          {authType === "none" && authStatus === "fail" && (
            <span className="font-normal text-red-400">{authHint}</span>
          )}
        </label>
        <select value={authType} onChange={(e) => setAuthType(e.target.value as DsAuthType)} className={dsFieldCls}>
          <option value="none">None</option>
          <option value="bearer">Bearer token</option>
          <option value="basic">Basic (username / password)</option>
          <option value="header">Custom header</option>
          <option value="query">Query parameter (e.g. ?key=)</option>
          <option value="service_identity" disabled={identitiesLoaded && !serviceIdentityAvailable}>
            Service identity (backend&apos;s own credentials)
            {identitiesLoaded && !serviceIdentityAvailable ? " — none configured" : ""}
          </option>
          <option value="google">Google (impersonated service account)</option>
        </select>

        {isGoogleSheets && (
          <div className="pt-1 space-y-1.5 text-[10px]">
            <p className="text-slate-400">
              No secret to enter — the backend impersonates its own Google service account and
              mints a fresh, narrowly scoped token per request.
            </p>
            {googleError ? (
              <p className="text-amber-400">{googleError}</p>
            ) : (
              <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 font-mono text-slate-500">
                <dt>reads as</dt>
                <dd className="text-slate-400 break-all">
                  {googleTemplate?.service_account || "loading…"}
                </dd>
                <dt>scopes</dt>
                <dd className="text-slate-400 break-all">{GOOGLE_SHEETS_SCOPES.join(", ")}</dd>
              </dl>
            )}
            <p className="text-slate-500">
              Each document is reached only if it has been shared with that address — which is
              also how access is revoked.
            </p>
          </div>
        )}

        {authType === "service_identity" && (
          <div className="pt-1 space-y-1.5 text-[10px]">
            {serviceIdentityAvailable ? (
              <>
                <p className="text-slate-400">
                  No secret to enter — the backend signs an assertion with its own key and mints a
                  fresh token per request.
                </p>
                {(usableIdentities.length > 1 || identityChoiceRequired) && (
                  <select
                    value={serviceIdentityName}
                    onChange={(e) => setServiceIdentityName(e.target.value)}
                    className={clsx(dsFieldMonoCls, !serviceIdentityName && "text-slate-500")}
                  >
                    <option value="">
                      {identities?.default_identity
                        ? `backend default (${identities.default_identity})`
                        : "select an identity…"}
                    </option>
                    {usableIdentities.map((i) => (
                      <option key={i.name} value={i.name}>{i.name}</option>
                    ))}
                  </select>
                )}
                {effectiveIdentity ? (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 font-mono text-slate-500">
                    <dt>identity</dt><dd className="text-slate-400">{effectiveIdentity.name}</dd>
                    <dt>authenticates as</dt><dd className="text-slate-400">{effectiveIdentity.client_id}</dd>
                    <dt>token endpoint</dt><dd className="text-slate-400 break-all">{effectiveIdentity.token_url}</dd>
                    <dt>scopes</dt><dd className="text-slate-400 break-all">{effectiveIdentity.scopes}</dd>
                  </dl>
                ) : (
                  <p className="text-amber-400">
                    This backend has several identities and no default — pick the one this
                    source should use.
                  </p>
                )}
                {effectiveIdentity && (
                  <p className="text-slate-500">
                    The target must accept this identity — its audience has to be among the scopes above.
                  </p>
                )}
              </>
            ) : (
              <p className="text-amber-400">
                {identities?.error
                  ?? identities?.identities.find((i) => i.error)?.error
                  ?? "Could not read the backend's service identities"}
              </p>
            )}
          </div>
        )}

        {authType === "bearer" && (
          <div className="pt-1 space-y-1.5">
            <div className="flex items-center gap-3">
              <label className="text-[10px] text-slate-500">Token</label>
              <div className="flex rounded-md overflow-hidden border border-slate-700">
                <button type="button" onClick={() => setTokenSource("config")}
                  disabled={configKeys.length === 0}
                  title={configKeys.length === 0 ? "No credentials configured on the backend" : "Use a credential already configured on the backend"}
                  className={clsx("px-2 py-0.5 text-[10px] transition-colors disabled:opacity-40",
                    tokenSource === "config" ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-400 hover:text-slate-200")}>
                  From backend config
                </button>
                <button type="button" onClick={() => setTokenSource("manual")}
                  className={clsx("px-2 py-0.5 text-[10px] transition-colors",
                    tokenSource === "manual" ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-400 hover:text-slate-200")}>
                  Paste token
                </button>
              </div>
            </div>
            {tokenSource === "config" ? (
              <>
                <select
                  value={tokenConfigKey}
                  onChange={(e) => setTokenConfigKey(e.target.value)}
                  className={clsx(dsFieldMonoCls, !tokenConfigKey && "text-slate-500")}
                >
                  <option value="">
                    {configKeysLoaded
                      ? (configKeys.length ? "select a credential…" : "no credentials configured")
                      : "loading…"}
                  </option>
                  {configKeys.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <p className="text-[10px] text-slate-500">
                  The backend resolves the key to its value on save and stores it — the value never reaches this browser.
                </p>
              </>
            ) : (
              <SecretInput
                value={token} onChange={setToken}
                placeholder={isEdit && initialAuthType === "bearer" ? "unchanged (********)" : "paste token"}
              />
            )}
          </div>
        )}
        {authType === "basic" && (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-[10px] text-slate-500">Username</label>
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" className={dsFieldMonoCls} />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] text-slate-500">Password</label>
              <SecretInput
                value={password} onChange={setPassword}
                placeholder={isEdit && initialAuthType === "basic" ? "unchanged (********)" : "password"}
              />
            </div>
          </div>
        )}
        {authType === "header" && (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-[10px] text-slate-500">Header name</label>
              <input value={headerName} onChange={(e) => setHeaderName(e.target.value)} placeholder="X-Api-Key" className={dsFieldMonoCls} />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] text-slate-500">Value</label>
              <SecretInput
                value={headerValue} onChange={setHeaderValue}
                placeholder={isEdit && initialAuthType === "header" ? "unchanged (********)" : "secret value"}
              />
            </div>
          </div>
        )}
        {authType === "query" && (
          <div className="pt-1 space-y-1.5">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="ds-query-param" className="text-[10px] text-slate-500">Parameter name</label>
                <input id="ds-query-param" value={queryParamName} onChange={(e) => setQueryParamName(e.target.value)} placeholder="key" className={dsFieldMonoCls} />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] text-slate-500">Secret from</label>
                <div className="flex rounded-md overflow-hidden border border-slate-700 w-fit">
                  {([
                    ["secret_ref", "Secret Manager"],
                    ["config", "Backend config"],
                    ["manual", "Paste value"],
                  ] as const).map(([value, label]) => (
                    <button key={value} type="button" onClick={() => setQuerySource(value)}
                      disabled={value === "config" && configKeys.length === 0}
                      className={clsx("px-2 py-0.5 text-[10px] transition-colors disabled:opacity-40",
                        querySource === value ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-400 hover:text-slate-200")}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {querySource === "secret_ref" && (
              <>
                <input
                  aria-label="Secret Manager reference"
                  value={querySecretRef} onChange={(e) => setQuerySecretRef(e.target.value)}
                  placeholder="secret-name[#property][@version]" className={dsFieldMonoCls}
                />
                <p className="text-[10px] text-slate-500">
                  Read by the backend per request. The reference must be bound to this base URL&apos;s
                  host in SECRET_HOST_BINDINGS.
                </p>
              </>
            )}
            {querySource === "config" && (
              <select
                aria-label="Backend config key"
                value={queryConfigKey}
                onChange={(e) => setQueryConfigKey(e.target.value)}
                className={clsx(dsFieldMonoCls, !queryConfigKey && "text-slate-500")}
              >
                <option value="">
                  {configKeysLoaded ? (configKeys.length ? "select a credential…" : "no credentials configured") : "loading…"}
                </option>
                {configKeys.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            )}
            {querySource === "manual" && (
              <SecretInput
                value={queryValue} onChange={setQueryValue}
                placeholder={isEdit && initialAuthType === "query" ? "unchanged (********)" : "secret value"}
              />
            )}
            <p className="text-[10px] text-slate-500">
              Sent as <span className="font-mono">?{queryParamName.trim() || "key"}=…</span> on every call; the
              value is redacted from logged and reported URLs.
            </p>
          </div>
        )}
      </div>

      {/* Which spreadsheet, and can we reach it */}
      {isGoogleSheets && (
        <GoogleSheetsPanel
          operations={ops.filter((o) => o.name.trim()).map((o) => draftToOp(o, "http"))}
          baseUrl={baseUrl.trim()}
          sourceId={isEdit ? datasource.id : null}
          serviceAccount={googleTemplate?.service_account ?? ""}
          spreadsheetId={spreadsheetId}
          onSpreadsheetIdChange={setSpreadsheetId}
          tab={sheetTab}
          onTabChange={setSheetTab}
        />
      )}

      {/* Declarative bindings over the attached spreadsheet. Each one compiles
          into an operation of this source, so they belong here next to the
          operation list rather than in a surface of their own. */}
      {isGoogleSheets && (
        <SheetBindingsPanel
          sourceId={isEdit ? datasource.id : null}
          fileId={spreadsheetId}
          fileName={name.trim()}
        />
      )}

      {/* GraphQL introspection — the endpoint URL is the schema endpoint */}
      {discovering && (
        <p className="text-xs text-slate-400 bg-slate-800/60 border border-slate-700 rounded-lg px-3 py-2 animate-pulse">
          Introspecting the GraphQL schema…
        </p>
      )}
      {discovered && (
        <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-800 rounded-lg px-3 py-2">
          <span className="flex-1">
            Schema introspected — {discovered.operations.length} quer{discovered.operations.length === 1 ? "y" : "ies"}
          </span>
          <button
            type="button"
            onClick={() => setOps(discovered.operations.map(opToDraft))}
            className="px-2 py-1 rounded-sm bg-emerald-800/60 hover:bg-emerald-700/60 text-emerald-200 font-medium transition-colors"
          >
            Fill operations
          </button>
        </div>
      )}

      {/* API specification import (optional) — nothing to import for a Google
          Sheets source: its operations come from the backend's template. */}
      {!isGoogleSheets && (
      <div className="space-y-1.5 rounded-lg border border-slate-700 bg-slate-800/30 p-3">
        <label className="text-xs font-medium text-slate-400">
          API specification <span className="text-slate-500 font-normal">— optional</span>
        </label>
        <p className="text-[10px] text-slate-500">
          {kind === "graphql"
            ? "The endpoint above is introspected automatically. Point this at a schema file or a different endpoint to import from there instead."
            : "Nothing is guessed from the base URL. Give the specification's URL, or upload the file, to fill in endpoints, arguments and response schemas."}
        </p>
        <div className="flex gap-2">
          <input
            value={schemaUrl}
            onChange={(e) => setSchemaUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); handleFetchSchema(); }
            }}
            placeholder={kind === "graphql" ? "https://api.example.com/graphql" : "https://api.example.com/openapi.json"}
            className={clsx(dsFieldMonoCls, "flex-1")}
          />
          <button
            type="button"
            onClick={handleFetchSchema}
            disabled={!schemaUrl.trim() || schemaBusy !== null}
            title="Fetch and parse the specification through the backend"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-sky-400 hover:text-sky-300 disabled:opacity-50 transition-colors shrink-0"
          >
            {schemaBusy === "url" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Fetch
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={schemaBusy !== null}
            title="Upload an OpenAPI/Swagger (JSON or YAML), GraphQL SDL or introspection file"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-sky-400 hover:text-sky-300 disabled:opacity-50 transition-colors shrink-0"
          >
            {schemaBusy === "file" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Upload file
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.yaml,.yml,.graphql,.gql,.txt,application/json,text/yaml"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleUploadSchema(file);
            }}
          />
        </div>
        {schemaError && (
          <p className="text-[11px] text-red-400 bg-red-950/30 border border-red-900 rounded-md px-2 py-1">
            {schemaError}
          </p>
        )}

        {imported && imported.operations.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center gap-2 text-[11px] text-emerald-300">
              <span className="flex-1 truncate" title={imported.source}>
                {imported.source} ({imported.kind}) — {imported.operations.length} operation
                {imported.operations.length === 1 ? "" : "s"}
              </span>
              <button type="button" onClick={() => setPicked(new Set(visibleImported.map((o) => o.name)))}
                className="text-sky-400 hover:text-sky-300 transition-colors">
                select {opFilter.trim() ? "shown" : "all"}
              </button>
              <button type="button" onClick={() => setPicked(new Set())}
                className="text-slate-400 hover:text-slate-200 transition-colors">
                none
              </button>
            </div>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-500" />
              <input
                value={opFilter} onChange={(e) => setOpFilter(e.target.value)}
                placeholder="filter operations…"
                className={clsx(dsFieldMonoCls, "pl-7")}
              />
            </div>
            <div className="max-h-56 overflow-y-auto rounded-md border border-slate-700 divide-y divide-slate-800">
              {visibleImported.length === 0 && (
                <p className="text-[10px] text-slate-500 italic px-2 py-2">Nothing matches that filter.</p>
              )}
              {visibleImported.map((op) => {
                const already = draftOpNames.has(op.name);
                return (
                  <label
                    key={op.name}
                    className={clsx(
                      "flex items-start gap-2 px-2 py-1.5 text-[10px]",
                      already ? "opacity-50" : "hover:bg-slate-800/60 cursor-pointer",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-sky-500"
                      disabled={already}
                      checked={already || picked.has(op.name)}
                      onChange={() => togglePicked(op.name)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-mono text-slate-300">{op.name}</span>
                      <MethodBadge method={op.method} className="ml-1 align-middle" />
                      <span className="ml-1 font-mono text-slate-500 break-all">
                        {op.path ?? (op.query ?? "").slice(0, 90)}
                      </span>
                      {op.params.length > 0 && (
                        <span className="ml-1 text-slate-500">
                          ({op.params.map((p) => `${p.name}${p.required ? "" : "?"}`).join(", ")})
                        </span>
                      )}
                      {op.summary && <span className="block text-slate-500">{op.summary}</span>}
                      {already && <span className="block text-slate-500 italic">already added</span>}
                    </span>
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              onClick={addPickedOperations}
              disabled={picked.size === 0}
              className="w-full py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium disabled:opacity-40 transition-colors"
            >
              {picked.size === 0
                ? "Select the operations this datasource needs"
                : `Add ${picked.size} selected operation${picked.size === 1 ? "" : "s"}`}
            </button>
          </div>
        )}
      </div>
      )}
    </ResourceEditorFrame>
  );
}

/** The datasource editor hosted in the main window instead of over the canvas. */
export function DatasourceEditor(props: Omit<DatasourceModalProps, "surface">) {
  return <DatasourceModal {...props} surface="center" />;
}
