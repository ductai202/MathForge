import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderRoute, teacher } from "./helpers";

describe("Overview class label", () => {
  it("does not double the word 'lớp'", async () => {
    mockApi({
      "GET /auth/me": { json: { user: teacher } },
      "GET /teacher/overview": { json: {
        students: 1, openClasses: 1, submissions7d: 0, submissionsPrev7d: 0, topClass: { name: "Lớp QA", avg10: 5 },
        todos: { pendingMembers: 0, pendingClassId: null, flaggedExams: 0, flaggedQuestions: 0, resetRequests: 0 },
        openAssignments: [], guests: { new7d: 0, uncontacted: 0 }, openGuestLinks: [],
      } },
    });
    renderRoute("/teacher");
    expect(await screen.findByText("Điểm TB Lớp QA")).toBeInTheDocument();
  });
});
