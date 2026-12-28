/**
 * Every icon in the app comes from here.
 *
 * The 51 call sites used to import straight from `lucide-react`, which meant
 * changing the icon set was a 51-file edit. Now it is this file: swap what a
 * name points at and everywhere follows.
 *
 * Names, props and sizes are lucide's, so nothing at a call site knows which
 * icons are drawn and which are lucide's — the drawn ones take `className`
 * and their colour from `currentColor` exactly the same way.
 *
 * The drawn set is in ./glyphs. It grows; the re-exports below shrink to
 * match. An icon still coming from lucide is one nobody has drawn yet, not a
 * decision.
 */
export {
  ArrowLeftGlyph as ArrowLeft,
  ArrowRightGlyph as ArrowRight,
  AssistantGlyph as Sparkles,
  BoardGlyph as Board,
  CalendarGlyph as Calendar,
  CalendarGlyph as CalendarDays,
  GoalsGlyph as Target,
  HabitsGlyph as CircleCheck,
  HabitsGlyph as CheckCircle2,
  HomeGlyph as Home,
  HomeGlyph as House,
  LifeCalendarGlyph as Hourglass,
  NotesGlyph as StickyNote,
  NotesGlyph as FileText,
  ProjectsGlyph as Folder,
  ProjectsGlyph as FolderKanban,
  TasksGlyph as ListTodo,
  TasksGlyph as ListChecks,
  CheckGlyph as Check,
  ChevronDownGlyph as ChevronDown,
  ChevronLeftGlyph as ChevronLeft,
  ChevronRightGlyph as ChevronRight,
  CloseGlyph as X,
  EnterGlyph as EnterKey,
  PencilGlyph as Pencil,
  PlayGlyph as Play,
  JiraMark,
  PlusGlyph as Plus,
  SearchGlyph as Search,
  TrashGlyph as Trash2,
  HomeTile,
  TasksTile,
  NotesTile,
  Newspaper,
  HabitsTile,
  GoalsTile,
  ProjectsTile,
  CalendarTile,
  LifeCalendarTile,
  AssistantTile,
} from "./glyphs";

export {
  ArrowDown,
  Bell,
  BellOff,
  ArrowUp,
  ArrowUpDown,
  Briefcase,
  GripVertical,
  CalendarPlus,
  CheckSquare,
  Download,
  Eye,
  EyeOff,
  FolderClosed,
  Hand,
  Heart,
  HelpCircle,
  KeyRound,
  Layers,
  Link2,
  Video,
  LogOut,
  Minus,
  Moon,
  MoreHorizontal,
  MousePointerClick,
  Pin,
  ArrowUpRight,
  Maximize2,
  Plug,
  RefreshCw,
  Repeat,
  Settings,
  Share,
  SlidersHorizontal,
  Smartphone,
  Square,
  Star,
  Sun,
  Tag,
  TriangleAlert,
  Users,
  Zap,
} from "lucide-react";
