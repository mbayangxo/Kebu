// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RegistrationForm } from "@/app/components/create/registration-form";
import type { RegistrationField } from "@/lib/create/space-registration";

/**
 * Real coverage for ledger D26's generic registration form component —
 * proven configurable (not hardcoded to any one business's fields) and
 * real (required fields actually block submission, values actually
 * reach the host unchanged).
 */
const NAME_EMAIL: RegistrationField[] = [
  { id: "name", label: "Name", type: "text", required: true },
  { id: "email", label: "Email", type: "email", required: true },
];

describe("RegistrationForm", () => {
  afterEach(() => cleanup());

  it("renders exactly the configured fields, not a fixed set", () => {
    render(<RegistrationForm fields={[{ id: "company", label: "Company", type: "text", required: false }]} onSubmit={vi.fn()} />);
    expect(screen.getByTestId("registration-company")).toBeInTheDocument();
    expect(screen.queryByTestId("registration-name")).not.toBeInTheDocument();
  });

  it("submits the real, trimmed values the visitor typed", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<RegistrationForm fields={NAME_EMAIL} onSubmit={onSubmit} />);
    await user.type(screen.getByTestId("registration-name"), "  Amina Diallo  ");
    await user.type(screen.getByTestId("registration-email"), "amina@example.com");
    await user.click(screen.getByTestId("registration-submit"));
    expect(onSubmit).toHaveBeenCalledWith({ name: "Amina Diallo", email: "amina@example.com" });
  });

  it("a required field left empty blocks submission — the submit button is disabled, and no submit happens", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<RegistrationForm fields={NAME_EMAIL} onSubmit={onSubmit} />);
    await user.type(screen.getByTestId("registration-name"), "Amina Diallo");
    expect(screen.getByTestId("registration-submit")).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("an optional field left empty does not block submission", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<RegistrationForm fields={[{ id: "name", label: "Name", type: "text", required: true }, { id: "note", label: "Note", type: "text", required: false }]} onSubmit={onSubmit} />);
    await user.type(screen.getByTestId("registration-name"), "Amina");
    await user.click(screen.getByTestId("registration-submit"));
    expect(onSubmit).toHaveBeenCalledWith({ name: "Amina", note: "" });
  });

  it("the submit label is configurable, defaulting to 'Register'", () => {
    render(<RegistrationForm fields={NAME_EMAIL} onSubmit={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Register" })).toBeInTheDocument();
    cleanup();
    render(<RegistrationForm fields={NAME_EMAIL} submitLabel="Join the show" onSubmit={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Join the show" })).toBeInTheDocument();
  });
});
