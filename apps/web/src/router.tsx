import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject } from "react-router";
import Login from "./pages/Login";
import TeacherLayout from "./pages/teacher/Layout";
import Overview from "./pages/teacher/Overview";
import Classes from "./pages/teacher/Classes";
import ClassDetail from "./pages/teacher/ClassDetail";
import Exams from "./pages/teacher/Exams";
import ExamPreview from "./pages/teacher/ExamPreview";
import Assign from "./pages/teacher/Assign";
import StudentStats from "./pages/teacher/StudentStats";
import Scores from "./pages/teacher/Scores";
import Import from "./pages/teacher/Import";
import ApiKeys from "./pages/teacher/ApiKeys";
import Settings from "./pages/teacher/Settings";
import Bank from "./pages/teacher/Bank";
import Documents from "./pages/teacher/Documents";
import StudentDocuments from "./pages/student/Documents";
import GuestLinks from "./pages/teacher/GuestLinks";
import Guests from "./pages/teacher/Guests";
import Register from "./pages/auth/Register";
import Pending from "./pages/auth/Pending";
import Forgot from "./pages/auth/Forgot";
import ChangePassword from "./pages/auth/ChangePassword";
import StudentLayout from "./pages/student/Layout";
import Home from "./pages/student/Home";
import AssignmentDetail from "./pages/student/AssignmentDetail";
import History from "./pages/student/History";
import Account from "./pages/student/Account";
import TakeTest from "./pages/student/TakeTest";
import Practice from "./pages/student/Practice";
import Result from "./pages/student/Result";
import GuestEntry from "./pages/guest/Entry";
import GuestTest from "./pages/guest/GuestTest";
import GuestResult from "./pages/guest/GuestResult";

export const routes: RouteObject[] = [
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
      { path: "bank", element: <Bank /> },
      { path: "docs", element: <Documents /> },
      { path: "classes", element: <Classes /> },
      { path: "classes/:id", element: <ClassDetail /> },
      { path: "students/:id", element: <StudentStats /> },
      { path: "assign", element: <Assign /> },
      { path: "scores", element: <Scores /> },
      { path: "api-keys", element: <ApiKeys /> },
      { path: "guest-links", element: <GuestLinks /> },
      { path: "guests", element: <Guests /> },
      { path: "settings", element: <Settings /> },
      { path: "attempts/:id", element: <Result /> },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
];

export const createAppRouter = () => createBrowserRouter(routes);
export const createTestRouter = (path: string) => createMemoryRouter(routes, { initialEntries: [path] });
