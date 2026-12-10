import React, { useEffect, useState } from 'react';
import { KeyRound, ShieldAlert, CheckCircle2, Loader2, Trash2, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ApiKeysConfig } from '../../types/audience';
import { validateMonidKey } from '../../services/monidService';
import { fetchAvailableGroqModels, validateGroqKey } from '../../services/groqService';
import { clearApiKeys, saveApiKeys } from '../../utils/audienceStorage';

interface ApiSetupScreenProps {
  initialKeys: ApiKeysConfig | null;
  onSave: (keys: ApiKeysConfig) => void;
  onCancel?: () => void;
}

const FALLBACK_MODELS = ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile'];

function formatGroqModelLabel(modelId: string): string {
  const lower = modelId.toLowerCase();
  const isFreeTier =
    lower.includes('llama-3.1') ||
    lower.includes('llama-3.3') ||
    lower.includes('llama-4') ||
    lower.includes('llama3') ||
    lower.includes('gemma') ||
    lower.includes('mixtral') ||
    lower.includes('qwen') ||
    lower.includes('deepseek');
  return `${modelId} (${isFreeTier ? 'Free' : 'Paid'})`;
}

export default function ApiSetupScreen({ initialKeys, onSave, onCancel }: ApiSetupScreenProps) {
  const [monidApiKey, setMonidApiKey] = useState(initialKeys?.monidApiKey || '');
  const [groqApiKey, setGroqApiKey] = useState(initialKeys?.groqApiKey || '');
  const [groqModel, setGroqModel] = useState(initialKeys?.groqModel || 'llama-3.3-70b-versatile');
  const [availableModels, setAvailableModels] = useState<string[]>(FALLBACK_MODELS);
  const [isValidating, setIsValidating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialKeys?.groqApiKey) {
      fetchAvailableGroqModels(initialKeys.groqApiKey).then((models) => {
        if (models.length > 0) {
          setAvailableModels(models);
          if (!models.includes(groqModel)) {
            setGroqModel(models[0]);
          }
        }
      });
    }
  }, [initialKeys?.groqApiKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage('Validating Monid API key...');
    setIsValidating(true);

    try {
      await validateMonidKey(monidApiKey);
      setStatusMessage('Validating Groq API key & fetching accessible models...');
      const models = await validateGroqKey(groqApiKey);
      let chosenModel = groqModel;
      if (models.length > 0) {
        setAvailableModels(models);
        if (!models.includes(chosenModel)) {
          chosenModel = models[0];
          setGroqModel(chosenModel);
        }
      }

      const config: ApiKeysConfig = {
        monidApiKey: monidApiKey.trim(),
        groqApiKey: groqApiKey.trim(),
        groqModel: chosenModel,
      };
      saveApiKeys(config);
      setStatusMessage('Both API keys verified and saved!');
      onSave(config);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to validate API keys.');
      setStatusMessage(null);
    } finally {
      setIsValidating(false);
    }
  };

  const handleRemoveKeys = () => {
    clearApiKeys();
    setMonidApiKey('');
    setGroqApiKey('');
    setError(null);
    setStatusMessage('Saved keys removed from localStorage.');
  };

  return (
    <div className="min-h-screen bg-[#121212] text-white flex items-center justify-center p-6 font-sans">
      <div className="w-full max-w-xl bg-[#1a1a1a] border border-white/10 rounded-2xl p-6 md:p-8 shadow-2xl">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="p-2 rounded-lg bg-[#242424] hover:bg-[#2f2f2f] text-neutral-400 hover:text-white transition"
              title="Back to Creator Tools"
            >
              <ArrowLeft size={18} />
            </Link>
            <div>
              <h1 className="text-xl font-bold flex items-center gap-2">
                <KeyRound size={20} className="text-red-500" />
                YouTube Audience Intelligence — API Setup
              </h1>
              <p className="text-xs text-neutral-400 mt-0.5">
                Connect your Monid and Groq API keys to start researching.
              </p>
            </div>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="text-xs px-3 py-1.5 rounded-lg bg-[#242424] hover:bg-[#2e2e2e] text-neutral-300 transition"
            >
              Back
            </button>
          )}
        </div>

        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 mb-6 flex gap-3 text-xs text-amber-200/90 leading-relaxed">
          <ShieldAlert size={18} className="text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-amber-300">Local Prototype Storage Notice:</span>{' '}
            Your API keys are stored locally in your browser&apos;s <code>localStorage</code> and sent
            directly from your browser to Monid and Groq. Do not use this on untrusted shared devices
            or with malicious browser extensions.
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-1.5">
              Monid API Key
            </label>
            <input
              type="password"
              required
              value={monidApiKey}
              onChange={(e) => setMonidApiKey(e.target.value)}
              placeholder="monid_live_..."
              className="w-full bg-[#121212] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white outline-none focus:border-amber-500 transition font-mono"
            />
            <p className="text-[11px] text-neutral-500 mt-1">
              Used via Monid <code>/v1/discover</code>, <code>/v1/inspect</code>, and <code>/v1/run</code> to fetch YouTube comments &amp; transcripts.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-1.5">
              Groq API Key
            </label>
            <input
              type="password"
              required
              value={groqApiKey}
              onChange={(e) => setGroqApiKey(e.target.value)}
              placeholder="gsk_..."
              className="w-full bg-[#121212] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white outline-none focus:border-amber-500 transition font-mono"
            />
            <p className="text-[11px] text-neutral-500 mt-1">
              Used for comment classification, topic discovery, content ideas, and contextual search.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-1.5">
              Groq Model
            </label>
            <select
              value={groqModel}
              onChange={(e) => setGroqModel(e.target.value)}
              className="w-full bg-[#121212] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white outline-none focus:border-amber-500 transition"
            >
              {availableModels.map((m) => (
                <option key={m} value={m}>
                  {formatGroqModelLabel(m)}
                </option>
              ))}
            </select>
          </div>

          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs rounded-xl p-3">
              {error}
            </div>
          )}

          {statusMessage && !error && (
            <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs rounded-xl p-3 flex items-center gap-2">
              {isValidating ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              {statusMessage}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-2">
            {initialKeys ? (
              <button
                type="button"
                onClick={handleRemoveKeys}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold transition"
              >
                <Trash2 size={14} /> Remove Saved Keys
              </button>
            ) : (
              <div />
            )}

            <button
              type="submit"
              disabled={isValidating}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm transition disabled:opacity-50"
            >
              {isValidating && <Loader2 size={16} className="animate-spin" />}
              Verify &amp; Save Keys
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
