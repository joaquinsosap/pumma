"use client";

import {
  Fragment,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Maximize2,
  Pencil,
  RefreshCw,
  X,
} from "@/components/icons";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { LETTERS, isBuilding, type Press } from "@/lib/improvements/rules";
import {
  answerSaid,
  outSaid,
  releaseSaid,
  sizeSaid,
  tonightSaid,
} from "@/lib/improvements/said";
import {
  cardsByProject,
  projectOf,
  releaseOf,
  sections,
  shotsOf,
  wasMissed,
  type ForProject,
  type ImprovementsData,
  type Picture,
  type Shot,
} from "@/lib/improvements/view";
import type { Improvement, PictureSlot } from "@/lib/schemas/improvement";
import { paint } from "@/lib/themes";
import { cn } from "@/lib/utils";
import {
  Deck,
  Keys,
  Letter,
  Option,
  Question,
  stayOnCard,
  useDeck,
  type DeckState,
} from "./Deck";
import { Line, More, lineKeys } from "./More";
import type { ImprovementsState } from "./use-improvements";

/** Wider than this it is a strip of the page, and goes over the answers instead of beside them. */
const STRIP = 3;
/** Up to this wide it is still readable whole on a phone. */
const FITS = 520;

type Large = { i: Improvement; slot: PictureSlot };
type On = {
  press: (i: Improvement, how: Press) => void;
  enlarge: (large: Large) => void;
};

function Pic({
  picture,
  alt,
  on,
  isNear = false,
}: {
  picture: Picture;
  alt: string;
  on?: boolean;
  /** Load it at once. The others wait until they are about to be seen. */
  isNear?: boolean;
}) {
  return (
    <picture
      data-on={on || undefined}
      style={{ "--w": picture.w, "--h": picture.h } as CSSProperties}
    >
      {picture.still && (
        <source
          media="(prefers-reduced-motion: reduce)"
          srcSet={picture.still}
        />
      )}
      {/* Behind the session, so not for the image optimiser. */}
      <img
        loading={isNear ? "eager" : "lazy"} // before src, or some browsers don't wait
        src={picture.src}
        alt={alt}
        draggable={false}
      />
    </picture>
  );
}

/** A small one, still. */
function Thumb({
  i,
  slot,
  onOpen,
}: {
  i: Improvement;
  slot?: PictureSlot;
  onOpen?: (slot: PictureSlot) => void;
}) {
  const shots = shotsOf(i);
  const shot = shots.find((s) => s.slot === slot) ?? shots[0];
  if (!shot) return null;
  const { src, still } = shot.picture;
  const picture = { ...shot.picture, src: still ?? src, still: null };
  if (!onOpen) {
    return (
      <span className="paper-thumb">
        <Pic picture={picture} alt="" />
      </span>
    );
  }
  return (
    <button
      type="button"
      className="paper-thumb"
      aria-label={`See it large: ${i.title}`}
      onClick={() => onOpen(shot.slot)}
    >
      <Pic picture={picture} alt="" />
    </button>
  );
}

function Flip({
  shots,
  at,
  onFlip,
}: {
  shots: Shot[];
  at: Shot;
  onFlip: (slot: PictureSlot) => void;
}) {
  return (
    <span role="group" aria-label="Which picture" className="paper-flip">
      {shots.map((s) => (
        <button
          key={s.slot}
          type="button"
          aria-pressed={s === at}
          onClick={() => onFlip(s.slot)}
        >
          {s.label}
        </button>
      ))}
    </span>
  );
}

const shotAt = (shots: Shot[], slot: PictureSlot) =>
  shots.find((s) => s.slot === slot) ?? shots[0];

/** The picture that flips between how it is and each way to do it. */
function Stage({
  i,
  shots,
  slot,
  onFlip,
  onLarge,
}: {
  i: Improvement;
  shots: Shot[];
  slot: PictureSlot;
  onFlip: (slot: PictureSlot) => void;
  onLarge: () => void;
}) {
  const at = shotAt(shots, slot);
  const { w, h } = shots[0].picture;
  return (
    <div className="min-w-0">
      <div className="paper-stage">
        <button
          type="button"
          aria-label={`See it large: ${i.title}`}
          style={
            { aspectRatio: `${w} / ${h}`, "--wide": w / h } as CSSProperties
          }
          onClick={onLarge}
        >
          {shots.map((s) => (
            <Pic
              key={s.slot}
              picture={s.picture}
              alt={s === at ? `${s.label}: ${s.line}` : ""}
              on={s === at}
            />
          ))}
        </button>
      </div>
      <div className="paper-look">
        {shots.length > 1 && <Flip shots={shots} at={at} onFlip={onFlip} />}
        <p aria-live="polite">{at.line}</p>
        <button
          type="button"
          className="paper-link flex min-h-8 items-center gap-1.5"
          onClick={onLarge}
        >
          <Maximize2 className="size-3" />
          Large
        </button>
      </div>
    </div>
  );
}

/** What just opened is seen whole. */
const intoView = (el: HTMLElement | null) =>
  el?.scrollIntoView({ block: "nearest" });

/** What they want in their own words. */
function Words({
  label,
  placeholder,
  start = "",
  isAsked = false,
  onSend,
  onClose,
}: {
  label: string;
  placeholder: string;
  start?: string;
  /** It is there because the card asks, so it waits to be pressed. */
  isAsked?: boolean;
  /** `keys` when it was sent with Enter. */
  onSend: (words: string, keys: boolean) => void;
  onClose?: () => void;
}) {
  const [words, setWords] = useState(start);
  const send = (keys: boolean) => {
    const said = words.trim();
    if (said) onSend(said, keys);
  };
  return (
    <form
      ref={isAsked ? null : intoView}
      className="paper-words"
      onSubmit={(e) => {
        e.preventDefault();
        send(false);
      }}
    >
      <textarea
        autoFocus={!isAsked}
        rows={1}
        maxLength={500}
        enterKeyHint="send"
        aria-label={label}
        placeholder={placeholder}
        value={words}
        onChange={(e) => setWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send(true);
          }
          if (e.key === "Escape" && onClose) {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <button className="paper-go" disabled={!words.trim()}>
        Send
      </button>
    </form>
  );
}

/** It is their answer already, so pressing it again changes nothing. */
const isPick = (i: Improvement, option: number) =>
  i.state === "picked" && i.pick === option;

/** One to decide about: what it is, how each way looks, and the answers. Open again, it shows the answer it has. */
function Idea({ i, deck, on }: { i: Improvement; deck: DeckState; on: On }) {
  const [slot, look] = useState<PictureSlot>("now");
  const [isWriting, write] = useState(false);
  const shots = shotsOf(i);
  // With no picture the answers have the width to themselves too.
  const isStrip =
    !shots.length || shots[0].picture.w / shots[0].picture.h > STRIP;
  const isPicked = i.state === "picked";
  const isOff = i.state === "refused";
  const ownWords = isPicked && i.pick === null;
  // Their answer to a question is what it gets built by.
  const isAsked = i.question !== "" && i.state === "waiting";
  const pick = (option: number) => (e: MouseEvent) =>
    deck.answer(i.id, e, () => {
      if (!isPick(i, option)) on.press(i, { kind: "pick", option });
    });
  const say = (words: string, keys: boolean) => {
    write(false);
    on.press(i, { kind: "words", words });
    deck.next(i.id, keys);
  };

  return (
    <div className="paper-idea" data-strip={isStrip || undefined}>
      <div className="paper-idea-what">
        <p className="paper-from">
          {i.where && <span>{i.where}</span>}
          {i.size && <span>{sizeSaid(i.size)}</span>}
        </p>
        <h3>{i.title}</h3>
        {i.what && <p className="mt-1.5 max-w-[68ch]">{i.what}</p>}
        {i.question && (
          <p className="mt-2 mb-2 font-semibold">The run asks: {i.question}</p>
        )}
        {isAsked && (
          <Words
            isAsked
            label={i.question}
            placeholder="Your answer"
            onSend={say}
          />
        )}
      </div>
      {shots.length > 0 && (
        <Stage
          i={i}
          shots={shots}
          slot={slot}
          onFlip={look}
          onLarge={() => on.enlarge({ i, slot: shotAt(shots, slot).slot })}
        />
      )}
      <div
        role="group"
        aria-label={`Which one? ${i.title}`}
        className="paper-opts"
      >
        {i.options.map((o, n) => (
          <Option
            key={n}
            letter={LETTERS[n]}
            name={o.name}
            line={o.line}
            hint={
              i.suggested === n ? `My pick${i.why ? `: ${i.why}` : ""}` : null
            }
            on={isPick(i, n)}
            onPick={pick(n)}
            onLook={() => look(LETTERS[n].toLowerCase() as PictureSlot)}
          />
        ))}
        {!i.options.length && (
          <Option
            letter={<Check className="size-3.5" />}
            name="Yes, build it"
            line="The way it is shown here."
            hint={i.why ? `Why: ${i.why}` : null}
            on={isPick(i, 0)}
            onPick={pick(0)}
            onLook={() => look("a")}
          />
        )}
      </div>
      <div className="paper-other">
        {!isAsked && (
          <button
            type="button"
            className="paper-choice"
            aria-expanded={isWriting}
            aria-pressed={ownWords}
            onClick={() => write(!isWriting)}
          >
            <Pencil className="size-3.5" />
            Something else
          </button>
        )}
        <button
          type="button"
          className="paper-choice"
          aria-pressed={isOff}
          onClick={(e) =>
            deck.answer(i.id, e, () => {
              if (!isOff) on.press(i, { kind: "refuse" });
            })
          }
        >
          <X className="size-3" />
          Not this one
        </button>
        {(isPicked || isOff) && (
          <>
            <button
              type="button"
              className="paper-link min-h-8"
              onClick={(e) => {
                stayOnCard(e);
                on.press(i, { kind: "undo" });
              }}
            >
              Take my answer back
            </button>
            <button
              type="button"
              className="paper-link min-h-8"
              onClick={(e) => deck.show(null, e)}
            >
              Keep it
            </button>
          </>
        )}
        <span className="ml-auto flex items-center gap-4">
          <Keys options={i.options.length} />
          {i.link.startsWith("https://") && (
            <a
              className="paper-link flex min-h-8 items-center gap-1"
              href={i.link}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open the plan page
              <ArrowUpRight className="size-3.5" />
            </a>
          )}
        </span>
        {isWriting && (
          <Words
            label="What should it be?"
            placeholder="Say it in your words, like: A, but slower"
            start={ownWords ? i.words : ""}
            onClose={() => write(false)}
            onSend={say}
          />
        )}
      </div>
    </div>
  );
}

/** One that was built and sent back: their words about it, to say in another way or to take back. */
function SentBack({
  i,
  deck,
  on,
}: {
  i: Improvement;
  deck: DeckState;
  on: On;
}) {
  return (
    <div>
      <h3>{i.title}</h3>
      <p className="mt-1.5 mb-2 font-semibold">
        {i.note || "What is off? The next run fixes it first."}
      </p>
      <Words
        label="What is off?"
        placeholder="What is off?"
        start={i.words}
        onClose={() => deck.next(i.id)}
        onSend={(words, keys) => {
          on.press(i, { kind: "fix", words });
          deck.next(i.id, keys);
        }}
      />
      <button
        type="button"
        className="paper-link min-h-8"
        onClick={(e) => deck.answer(i.id, e, () => on.press(i, { kind: "undo" }))}
      >
        It is fine as it is
      </button>
    </div>
  );
}

const laneOf = (project: ForProject | null) =>
  ({
    "--lane": project ? paint(project.color) : "var(--muted)",
  }) as CSSProperties;

/** The project one is for, before its line. */
function Of({ project }: { project: ForProject | null }) {
  if (!project) return null;
  return (
    <span className="paper-of" style={laneOf(project)}>
      <i className="paper-dot" />
      {project.title}
    </span>
  );
}

/** One that was built: how it looks, whether it is out, and a way to send it back. */
function Built({
  i,
  project,
  running,
  on,
}: {
  i: Improvement;
  /** Null where there is only one to be for. */
  project: ForProject | null;
  running: string | null;
  on: On;
}) {
  const [isWriting, write] = useState(false);
  const release = releaseOf(i, running);
  const last = shotsOf(i).at(-1);
  return (
    <div className="paper-built">
      <Thumb
        i={i}
        slot={last?.slot}
        onOpen={(slot) => on.enlarge({ i, slot })}
      />
      <div className="paper-built-what">
        <b className="font-semibold">{i.title}</b>
        {(project || i.result) && (
          <p className="text-[13px] text-muted">
            <Of project={project} />
            {i.result}
          </p>
        )}
      </div>
      <div className="paper-built-acts">
        {release && (
          <span
            className={cn(
              "text-[13px] font-semibold",
              release === "live" ? "text-[var(--habit-ink)]" : "text-muted",
            )}
          >
            {releaseSaid[release]}
          </span>
        )}
        <button
          type="button"
          className="paper-choice"
          onClick={() => on.press(i, { kind: "good" })}
        >
          Looks good
        </button>
        <button
          type="button"
          className="paper-link min-h-8"
          aria-expanded={isWriting}
          onClick={() => write(!isWriting)}
        >
          Fix it
        </button>
      </div>
      {isWriting && (
        <Words
          label={`What is off? ${i.title}`}
          placeholder="What is off? The next run fixes it first."
          onClose={() => write(false)}
          onSend={(words) => on.press(i, { kind: "fix", words })}
        />
      )}
    </div>
  );
}

/** What stands for an answer in the list. */
function badge(i: Improvement): ReactNode {
  if (i.state === "refused") return <X className="size-3" />;
  if (i.again) return <RefreshCw className="size-3.5" />;
  if (i.pick === null) return <Pencil className="size-3.5" />;
  return i.options.length ? LETTERS[i.pick] : <Check className="size-3.5" />;
}

/** An answer they gave, on the list of what gets built or turned down. */
function Answered({
  i,
  project,
  now,
  onChange,
}: {
  i: Improvement;
  project: ForProject | null;
  now: string;
  onChange: (e: MouseEvent) => void;
}) {
  const isOff = i.state === "refused";
  return (
    <div className="paper-row paper-pick">
      <Letter on={!isOff}>{badge(i)}</Letter>
      <div className="flex-1">
        <b className={isOff ? "font-medium text-muted" : "font-semibold"}>
          {i.title}
        </b>
        <p className="text-[13px] text-muted">
          <Of project={project} />
          {answerSaid(i)}
        </p>
        {i.note && (
          <p className="text-[13px] text-muted">Not built yet: {i.note}</p>
        )}
      </div>
      {isBuilding(i, now) ? (
        <span className="shrink-0 text-[13px] text-muted">Being built now</span>
      ) : (
        <button type="button" className="paper-link min-h-8" onClick={onChange}>
          Change
        </button>
      )}
    </div>
  );
}

/** A picture as large as the screen lets it, with the way it shows one press away. */
function Viewer({
  large: { i, slot },
  onFlip,
  onPick,
}: {
  large: Large;
  onFlip: (slot: PictureSlot) => void;
  onPick: (option: number) => void;
}) {
  const shots = shotsOf(i);
  const at = shotAt(shots, slot);
  const option = i.options.length
    ? LETTERS.findIndex((l) => l === at?.label)
    : at?.slot === "a"
      ? 0
      : -1;
  const canPick = i.state !== "built" && !i.again && option >= 0;
  const step = (by: number) => {
    const n = shots.indexOf(at) + by + shots.length;
    onFlip(shots[n % shots.length].slot);
  };
  if (!at) return null;
  return (
    <div
      tabIndex={-1}
      className="paper-viewer flex min-h-0 flex-1 flex-col gap-3 outline-none"
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        step(by);
      }}
    >
      <DialogTitle className="paper-dialog-title pr-10">{i.title}</DialogTitle>
      <div
        className="paper-large"
        data-strip={at.picture.w / at.picture.h > STRIP || undefined}
        data-fits={at.picture.w <= FITS || undefined}
      >
        {shots.map((s) => (
          <Pic
            key={s.slot}
            picture={s.picture}
            alt={`${s.label}: ${s.line}`}
            on={s === at}
            isNear
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Flip shots={shots} at={at} onFlip={onFlip} />
        <p className="m-0 flex-[1_1_200px] text-muted">{at.line}</p>
        {canPick && (
          <button
            type="button"
            className="paper-go"
            onClick={() => onPick(option)}
          >
            {i.options.length ? `Build ${LETTERS[option]}` : "Build it"}
          </button>
        )}
      </div>
    </div>
  );
}

/** Stands over the ones for a project, as long as one of them waits. */
function For({
  project,
  left,
}: {
  project: ForProject | null;
  left: number;
}) {
  if (!left) return null;
  return (
    <h4 className="paper-for" style={laneOf(project)}>
      <i className="paper-dot" />
      {project?.title ?? "No project"}
      <small>{left} to pick</small>
    </h4>
  );
}

const RUN = "Tonight’s run builds your picks first, then plans new ones.";

/** A list under its name. With nothing left to pick it is one line of a table, and opens. */
function Group({
  title,
  note,
  count,
  isShort,
  isTight = false,
  children,
}: {
  title: string;
  /** A few words under the name while it is one line. */
  note?: string;
  count: number;
  isShort: boolean;
  /** What follows sits right under the name. */
  isTight?: boolean;
  children: ReactNode;
}) {
  const [isOpen, open] = useState(false);
  // One tree for both looks, so words somebody is typing in it outlive the last pick.
  return (
    <div className={isShort ? undefined : "mt-4"}>
      <h3 className={isShort || isTight ? undefined : "mb-2"}>
        {isShort ? (
          <Line
            name={title}
            note={note}
            value={count}
            open={isOpen}
            onOpen={() => open(!isOpen)}
          />
        ) : (
          title
        )}
      </h3>
      <div
        className={isShort ? "paper-more" : "contents"}
        data-expanded={isOpen}
        inert={isShort && !isOpen}
      >
        <div className={isShort ? "min-h-0 overflow-hidden" : "contents"}>
          <div className={isShort ? "paper-inside" : "contents"}>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/** What a helper offers to build: what came out, what to pick next, and what gets built tonight. */
export function Improvements({
  data,
  state: { items, press },
}: {
  data: ImprovementsData;
  state: ImprovementsState;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element | null>(null);
  const [isLarge, setIsLarge] = useState(false);
  // Stays while the dialog leaves.
  const [large, setLarge] = useState<Large | null>(null);
  // As it is now, not as it was when it opened.
  const shown = large && {
    ...large,
    i: items.find((i) => i.id === large.i.id) ?? large.i,
  };
  const enlarge = (next: Large) => {
    opener.current = document.activeElement;
    setLarge(next);
    setIsLarge(true);
  };

  const { waiting, tonight, refused, built } = sections(items, data.now);
  const { projects } = data;
  const groups = cardsByProject(items, projects, data.now);
  // With one project there is nothing to tell apart.
  const nameOf = (i: Improvement) =>
    projects.length > 1 ? projectOf(i, projects) : null;
  const deck = useDeck(
    groups.flatMap((g) => g.items.map((i) => i.id)),
    (id) => waiting.some((i) => i.id === id),
    heading,
  );
  const on: On = { press, enlarge };
  const picks = built.filter((i) => i.asked);
  const fixes = built.filter((i) => !i.asked);
  // Nothing is left to answer, so it reads at a glance.
  const isShort = !waiting.length;
  const isMissed = wasMissed({ items, lastRead: data.lastRead }, data.now);
  const came = (title: string, list: Improvement[]) =>
    list.length > 0 && (
      <div onKeyDown={isShort ? lineKeys : undefined}>
        <Group
          title={title}
          note={outSaid(list.map((i) => releaseOf(i, data.running)))}
          count={list.length}
          isShort={isShort}
        >
          <More
            items={list.map((i) => (
              <Built
                key={i.id}
                i={i}
                project={nameOf(i)}
                running={data.running}
                on={on}
              />
            ))}
          />
        </Group>
      </div>
    );
  const answered = (list: Improvement[]) =>
    list.map((i) => (
      <Answered
        key={i.id}
        i={i}
        project={nameOf(i)}
        now={data.now}
        onChange={(e) => deck.show(i.id, e)}
      />
    ));

  return (
    <section
      className="paper-section paper-ideas"
      aria-labelledby="paper-ideas-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="paper-ideas-title" ref={heading} tabIndex={-1}>
          Improvements
        </h2>
        <span aria-live="polite" className="paper-label text-muted">
          {waiting.length
            ? `${waiting.length} to pick`
            : tonight.length
              ? "All picked"
              : ""}
        </span>
      </div>
      {!isShort && (
        <p className="text-[13px] text-muted">Press the one you want. {RUN}</p>
      )}
      {came("Built from your picks", picks)}
      <Deck deck={deck}>
        {waiting.length > 0 && <h3 className="mt-4">Pick what comes next</h3>}
        {groups.map(({ project, items: cards }) => (
          <Fragment key={project?.id ?? "none"}>
            {groups.length > 1 && (
              <For
                project={project}
                left={cards.filter((i) => i.state === "waiting").length}
              />
            )}
            {cards.map((i) => (
              <Question
                key={i.id}
                id={i.id}
                deck={deck}
                line={
                  i.state === "waiting" && (
                    <button
                      type="button"
                      className="paper-q-line"
                      onClick={(e) => deck.show(i.id, e)}
                    >
                      <Thumb i={i} />
                      <span>{i.title}</span>
                      <small>
                        {i.options.length > 1
                          ? `${i.options.length} options`
                          : "Yes or no"}
                      </small>
                      <ChevronDown className="size-3.5 shrink-0 text-muted" />
                    </button>
                  )
                }
              >
                {i.again ? (
                  <SentBack i={i} deck={deck} on={on} />
                ) : (
                  <Idea i={i} deck={deck} on={on} />
                )}
              </Question>
            ))}
          </Fragment>
        ))}
        {tonight.length > 0 && (
          <Group
            title="Gets built tonight"
            note={tonightSaid({
              building: tonight.filter((i) => isBuilding(i, data.now)).length,
              held: tonight.filter((i) => i.note).length,
              isMissed,
            })}
            count={tonight.length}
            isShort={isShort}
            isTight
          >
            <p className="mb-2 text-[13px] text-muted">
              {isShort && `${RUN} `}
              In this order. You can change your mind until it starts.
            </p>
            {isMissed && (
              <p className="mb-2 rounded-lg bg-surface2 px-3 py-2 text-[13px]">
                Nobody came for these last night, so nothing was built. The
                computer that does it may have been off.
              </p>
            )}
            {answered(tonight)}
          </Group>
        )}
        {refused.length > 0 && (
          <Group title="Turned down" count={refused.length} isShort={isShort}>
            {answered(refused)}
          </Group>
        )}
      </Deck>
      {came("Fixed without asking", fixes)}
      <Dialog open={isLarge} onOpenChange={setIsLarge}>
        <DialogContent
          aria-describedby={undefined}
          className="paper-dialog flex h-[calc(100dvh-2rem)] max-w-[1400px] flex-col p-4 sm:p-5"
          // On the picture, so the arrows flip it and no button is lit.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement)
              .querySelector<HTMLElement>(".paper-viewer")
              ?.focus();
          }}
          // Back to the picture it came from, or to the top when that card has folded.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const from = opener.current;
            const isThere =
              from instanceof HTMLElement &&
              from.isConnected &&
              !from.closest("[inert]");
            (isThere ? from : heading.current)?.focus({ preventScroll: true });
          }}
        >
          {shown && (
            <Viewer
              large={shown}
              onFlip={(slot) => setLarge({ ...shown, slot })}
              onPick={(option) => {
                const { i } = shown;
                if (!isPick(i, option)) press(i, { kind: "pick", option });
                setIsLarge(false);
                deck.next(i.id);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
