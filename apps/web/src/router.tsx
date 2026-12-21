import { lazy, Suspense, type ComponentType } from "react";
import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject } from "react-router";
import Login from "./pages/Login";
import StudentLayout from "./pages/student/Layout";
import Home from "./pages/student/Home";
import Register from "./pages/auth/Register";
import Pending from "./pages/auth/Pending";
import Forgot from "./pages/auth/Forgot";
import ChangePassword from "./pages/auth/ChangePassword";
import RootError from "./components/RootError";

/** Trang tải theo route (tách chunk): học sinh không phải tải trang giáo viên. */
function page(load: () => Promise<{ default: ComponentType }>) {
  const C = lazy(load);
  return function LazyPage() {
    return (
      <Suspense fallback={<p role="status" className="p-6 text-sm text-muted text-center">Đang tải…</p>}>
        <C />
      </Suspense>
    );
  };
}

const TeacherLayout = page(() => import("./pages/teacher/Layout"));
const Overview = page(() => import("./pages/teacher/Overview"));
const Classes = page(() => import("./pages/teacher/Classes"));
const ClassDetail = page(() => import("./pages/teacher/ClassDetail"));
const Exams = page(() => import("./pages/teacher/Exams"));
const ExamPreview = page(() => import("./pages/teacher/ExamPreview"));
const Assign = page(() => import("./pages/teacher/Assign"));
const StudentStats = page(() => import("./pages/teacher/StudentStats"));
const Scores = page(() => import("./pages/teacher/Scores"));
const EssayQueue = page(() => import("./pages/teacher/EssayQueue"));
const EssayGrade = page(() => import("./pages/teacher/EssayGrade"));
const AiSettings = page(() => import("./pages/teacher/AiSettings"));
const Import = page(() => import("./pages/teacher/Import"));
const ApiKeys = page(() => import("./pages/teacher/ApiKeys"));
const Guide = page(() => import("./pages/teacher/Guide"));
const Settings = page(() => import("./pages/teacher/Settings"));
const Bank = page(() => import("./pages/teacher/Bank"));
const Documents = page(() => import("./pages/teacher/Documents"));
const StudentDocuments = page(() => import("./pages/student/Documents"));
const Library = page(() => import("./pages/teacher/Library"));
const GuestLinks = page(() => import("./pages/teacher/GuestLinks"));
const Guests = page(() => import("./pages/teacher/Guests"));
const AssignmentDetail = page(() => import("./pages/student/AssignmentDetail"));
const StudentLibrary = page(() => import("./pages/student/Library"));
const Search = page(() => import("./pages/student/Search"));
const History = page(() => import("./pages/student/History"));
const Account = page(() => import("./pages/student/Account"));
const TakeTest = page(() => import("./pages/student/TakeTest"));
const Practice = page(() => import("./pages/student/Practice"));
const Result = page(() => import("./pages/student/Result"));
const GuestEntry = page(() => import("./pages/guest/Entry"));
const GuestTest = page(() => import("./pages/guest/GuestTest"));
const GuestResult = page(() => import("./pages/guest/GuestResult"));

const childRoutes: RouteObject[] = [
  { path: "/login", element: <Login /> },
  { path: "/register", element: <Register /> },
  { path: "/pending", element: <Pending /> },
  { path: "/forgot", element: <Forgot /> },
  { path: "/change-password", element: <ChangePassword /> },
  // Khách: ngoài mọi layout có đăng nhập.
  { path: "/k/:code", element: <GuestEntry /> },
  { path: "/k/:code/test", element: <GuestTest /> },
  { path: "/k/:code/result", element: <GuestResult /> },
  // Các route con của học sinh: Task 9 (đây), 10-12 thêm làm bài, ôn tập, kết quả.
  {
    path: "/",
    element: <StudentLayout />,
    children: [
      { index: true, element: <Home /> },
      { path: "assignments/:id", element: <AssignmentDetail /> },
      { path: "attempts/:id", element: <TakeTest /> },
      { path: "attempts/:id/result", element: <Result /> },
      { path: "practice/:id", element: <Practice /> },
      { path: "library", element: <StudentLibrary /> },
      { path: "library/:nodeId", element: <StudentLibrary /> },
      { path: "search", element: <Search /> },
      { path: "history", element: <History /> },
      { path: "docs", element: <StudentDocuments /> },
      { path: "me", element: <Account /> },
    ],
  },
  {
    path: "/teacher",
    element: <TeacherLayout />,
    children: [
      { index: true, element: <Overview /> },
      { path: "exams", element: <Exams /> },
      { path: "exams/:id", element: <ExamPreview /> },
      { path: "import", element: <Import /> },
      { path: "huong-dan", element: <Guide /> },
      { path: "bank", element: <Bank /> },
      { path: "docs", element: <Documents /> },
      { path: "library", element: <Library /> },
      { path: "classes", element: <Classes /> },
      { path: "classes/:id", element: <ClassDetail /> },
      { path: "students/:id", element: <StudentStats /> },
      { path: "assign", element: <Assign /> },
      { path: "scores", element: <Scores /> },
      { path: "api-keys", element: <ApiKeys /> },
      { path: "guest-links", element: <GuestLinks /> },
      { path: "guests", element: <Guests /> },
      { path: "grading", element: <EssayQueue /> },
      { path: "grading/:attemptId/:number", element: <EssayGrade /> },
      { path: "settings", element: <Settings /> },
      { path: "settings/ai", element: <AiSettings /> },
      { path: "attempts/:id", element: <Result /> },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
];

/** Một route gốc không đường dẫn: lỗi ở bất kỳ trang nào (kể cả chunk tải lỗi sau khi triển khai) rơi vào RootError. */
export const routes: RouteObject[] = [{ errorElement: <RootError />, children: childRoutes }];

export const createAppRouter = () => createBrowserRouter(routes);
export const createTestRouter = (path: string) => createMemoryRouter(routes, { initialEntries: [path] });
