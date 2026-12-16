import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject } from "react-router";
import Login from "./pages/Login";
import TeacherLayout from "./pages/teacher/Layout";
import TeacherHome from "./pages/teacher/Home";
import Exams from "./pages/teacher/Exams";
import ExamPreview from "./pages/teacher/ExamPreview";
import Import from "./pages/teacher/Import";
import ApiKeys from "./pages/teacher/ApiKeys";

export const routes: RouteObject[] = [
  { path: "/", element: <Navigate to="/teacher" replace /> },
  { path: "/login", element: <Login /> },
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
