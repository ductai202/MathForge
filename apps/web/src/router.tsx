import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject } from "react-router";
import Login from "./pages/Login";
import TeacherLayout from "./pages/teacher/Layout";
import TeacherHome from "./pages/teacher/Home";
import Exams from "./pages/teacher/Exams";
import ExamPreview from "./pages/teacher/ExamPreview";
import Import from "./pages/teacher/Import";
import ApiKeys from "./pages/teacher/ApiKeys";
import Register from "./pages/auth/Register";
import Pending from "./pages/auth/Pending";
import Forgot from "./pages/auth/Forgot";
import ChangePassword from "./pages/auth/ChangePassword";
import StudentLayout from "./pages/student/Layout";

export const routes: RouteObject[] = [
  { path: "/login", element: <Login /> },
  { path: "/register", element: <Register /> },
  { path: "/pending", element: <Pending /> },
  { path: "/forgot", element: <Forgot /> },
  { path: "/change-password", element: <ChangePassword /> },
  // Các route con của học sinh được thêm ở Task 9-12.
  { path: "/", element: <StudentLayout />, children: [] },
  {
    path: "/teacher",
    element: <TeacherLayout />,
    children: [
      { index: true, element: <TeacherHome /> },
      { path: "exams", element: <Exams /> },
      { path: "exams/:id", element: <ExamPreview /> },
      { path: "import", element: <Import /> },
      { path: "api-keys", element: <ApiKeys /> },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
];

export const createAppRouter = () => createBrowserRouter(routes);
export const createTestRouter = (path: string) => createMemoryRouter(routes, { initialEntries: [path] });
