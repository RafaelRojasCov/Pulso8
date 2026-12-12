import { useEffect, useId, useRef, useState } from 'react';
import { es } from '../i18n/es';
import { PACK_LIMITS, slugify } from '../song/pack';
import type { UserSound } from '../song/userSounds';
import { Button } from './components/Button';
import { runUserPackExport } from './packActions';

const t = es.exportPack;

const INPUT =
  'mt-1 h-9 w-full rounded-control bg-sunken px-3 text-ink transition-colors hover:bg-raised-hover focus:bg-sunken';

interface ExportPackFormProps {
  sounds: readonly UserSound[];
  /** El id del título: el diálogo que lo contiene lo usa como su nombre. */
  titleId?: string;
  /** Se guardó el paquete: el mensaje de lo que pasó. */
  onSaved: (message: string) => void;
  onCancel: () => void;
}

/** Formulario para exportar Mis sonidos como un paquete `.pulso8pack`. */
export function ExportPackForm({ sounds, titleId, onSaved, onCancel }: ExportPackFormProps) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(sounds.map((s) => s.id)));
  const [name, setName] = useState('');
  const [id, setId] = useState('');
  const [idEdited, setIdEdited] = useState(false);
  const [version, setVersion] = useState('1.0');
  const [author, setAuthor] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const ids = { name: useId(), id: useId(), idHint: useId(), version: useId(), author: useId(), description: useId() };

  useEffect(() => first.current?.focus(), []);

  const changeName = (value: string) => {
    setName(value);
    if (!idEdited) setId(value.trim() === '' ? '' : slugify(value));
  };

  const toggle = (soundId: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(soundId)) next.add(soundId);
      return next;
    });

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await runUserPackExport(
        sounds.filter((s) => chosen.has(s.id)).map((s) => s.id),
        { id: id.trim(), name: name.trim(), version: version.trim(), author: author.trim(), description: description.trim() },
      );
      if (outcome === null) return;
      if (outcome.ok) onSaved(outcome.message);
      else setError(outcome.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h2 id={titleId} className="text-title font-medium">{t.title}</h2>
      <p className="mt-2 text-ink-soft">{t.intro}</p>
      <fieldset className="mt-4">
        <legend className="text-label text-ink-soft">{t.sounds}</legend>
        <div className="mt-1 flex max-h-40 flex-col gap-1 overflow-y-auto">
          {sounds.map((sound) => (
            <label key={sound.id} className="flex h-8 items-center gap-3 rounded-control px-3 hover:bg-raised-hover">
              <input type="checkbox" checked={chosen.has(sound.id)} onChange={() => toggle(sound.id)} />
              <span className="truncate">{sound.instrument.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
        <label htmlFor={ids.name} className="col-span-2 text-label text-ink-soft">
          {t.name}
          <input
            ref={first}
            id={ids.name}
            type="text"
            value={name}
            maxLength={PACK_LIMITS.packName}
            autoComplete="off"
            onChange={(event) => changeName(event.target.value)}
            className={INPUT}
          />
        </label>
        <label htmlFor={ids.id} className="text-label text-ink-soft">
          {t.id}
          <input
            id={ids.id}
            type="text"
            value={id}
            maxLength={PACK_LIMITS.id}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={ids.idHint}
            onChange={(event) => {
              setIdEdited(true);
              setId(event.target.value);
            }}
            className={INPUT}
          />
        </label>
        <label htmlFor={ids.version} className="text-label text-ink-soft">
          {t.version}
          <input
            id={ids.version}
            type="text"
            value={version}
            maxLength={20}
            autoComplete="off"
            onChange={(event) => setVersion(event.target.value)}
            className={INPUT}
          />
        </label>
        <p id={ids.idHint} className="col-span-2 text-label text-ink-soft">
          {t.idHint}
        </p>
        <label htmlFor={ids.author} className="col-span-2 text-label text-ink-soft">
          {t.author}
          <input
            id={ids.author}
            type="text"
            value={author}
            maxLength={PACK_LIMITS.author}
            autoComplete="off"
            onChange={(event) => setAuthor(event.target.value)}
            className={INPUT}
          />
        </label>
        <label htmlFor={ids.description} className="col-span-2 text-label text-ink-soft">
          {t.description}
          <textarea
            id={ids.description}
            value={description}
            rows={2}
            maxLength={PACK_LIMITS.description}
            onChange={(event) => setDescription(event.target.value)}
            className={`${INPUT} h-auto py-2`}
          />
        </label>
      </div>
      <p role="alert" className="mt-3 min-h-6 font-medium">
        {error}
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <Button onClick={onCancel}>{t.cancel}</Button>
        <button
          type="submit"
          aria-disabled={busy || undefined}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-control bg-accent px-3 font-medium text-on-color transition-colors hover:bg-accent-hover aria-disabled:opacity-40"
        >
          {t.save}
        </button>
      </div>
    </form>
  );
}
