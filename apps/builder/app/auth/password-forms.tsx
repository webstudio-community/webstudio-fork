import type { ReactNode } from "react";
import { Form, Link, useNavigation } from "@remix-run/react";
import {
  Button,
  cssVar,
  Flex,
  InputField,
  Text,
  theme,
  webstudioBrand,
} from "@webstudio-is/design-system";
import { WebstudioIcon } from "@webstudio-is/icons";
import {
  authPath,
  loginPath,
  passwordLinkRequestPath,
} from "~/shared/router-utils";

export const PasswordLogin = ({
  isSignupEnabled,
  isPasswordResetEnabled,
}: {
  isSignupEnabled?: boolean;
  isPasswordResetEnabled?: boolean;
}) => (
  <Form method="post" action={authPath({ provider: "password" })}>
    <Flex direction="column" gap="2">
      <InputField
        name="email"
        type="email"
        required
        autoComplete="username"
        aria-label="Email"
        placeholder="Email"
      />
      <InputField
        name="password"
        type="password"
        required
        autoComplete="current-password"
        aria-label="Password"
        placeholder="Password"
      />
      <Button color="primary" type="submit">
        Sign in
      </Button>
      <Flex justify="between">
        {isPasswordResetEnabled && (
          <Link to={passwordLinkRequestPath("reset")}>Forgot password?</Link>
        )}
        {isSignupEnabled && (
          <Link to={passwordLinkRequestPath("signup")}>Create an account</Link>
        )}
      </Flex>
    </Flex>
  </Form>
);

const PasswordPage = ({
  title,
  errorMessage,
  children,
}: {
  title: string;
  errorMessage?: string;
  children: ReactNode;
}) => (
  <Flex
    align="center"
    justify="center"
    css={{
      height: "100vh",
      color: cssVar("--foreground-primary"),
      background: webstudioBrand.backgroundGradient,
    }}
  >
    <Flex
      direction="column"
      align="center"
      gap="6"
      css={{
        width: theme.spacing[35],
        minWidth: theme.spacing[20],
        padding: theme.spacing[17],
        borderRadius: theme.spacing[5],
        backgroundColor: `oklch(from ${cssVar("--background-primary")} l c h / 50%)`,
      }}
    >
      <WebstudioIcon size={48} />
      <Text variant="brandSectionTitle" as="h1" align="center">
        {title}
      </Text>
      {children}
      {errorMessage !== undefined && (
        <Text align="center" color="destructive" role="alert">
          {errorMessage}
        </Text>
      )}
      <Link to={loginPath({})}>Back to sign in</Link>
    </Flex>
  </Flex>
);

export const PasswordLinkRequest = ({
  mode,
  isSent,
  errorMessage,
}: {
  mode: "signup" | "reset";
  isSent: boolean;
  errorMessage?: string;
}) => {
  const navigation = useNavigation();
  return (
    <PasswordPage
      title={mode === "signup" ? "Create an account" : "Forgot password"}
      errorMessage={errorMessage}
    >
      {isSent ? (
        <Text align="center" role="status">
          If this address can be used here, you will receive an email with a
          link to choose your password.
        </Text>
      ) : (
        <Form method="post" style={{ width: "100%" }}>
          <Flex direction="column" gap="2">
            <InputField
              name="email"
              type="email"
              required
              autoFocus
              autoComplete="email"
              aria-label="Email"
              placeholder="Email"
            />
            <Button
              color="primary"
              type="submit"
              disabled={navigation.state !== "idle"}
            >
              Send me a link
            </Button>
          </Flex>
        </Form>
      )}
    </PasswordPage>
  );
};

export const PasswordSetup = ({
  email,
  minLength,
  maxLength,
  errorMessage,
}: {
  email?: string;
  minLength: number;
  maxLength: number;
  errorMessage?: string;
}) => {
  const navigation = useNavigation();
  if (email === undefined) {
    return (
      <PasswordPage
        title="Link expired"
        errorMessage={errorMessage ?? "This link is invalid or has expired."}
      >
        <Text align="center">Ask for a new link to choose your password.</Text>
      </PasswordPage>
    );
  }
  return (
    <PasswordPage title="Choose your password" errorMessage={errorMessage}>
      <Form method="post" style={{ width: "100%" }}>
        <Flex direction="column" gap="2">
          <InputField
            name="email"
            type="email"
            readOnly
            autoComplete="username"
            aria-label="Email"
            value={email}
          />
          <InputField
            name="password"
            type="password"
            required
            autoFocus
            minLength={minLength}
            maxLength={maxLength}
            autoComplete="new-password"
            aria-label="New password"
            placeholder={`New password (${minLength} characters minimum)`}
          />
          <InputField
            name="confirmation"
            type="password"
            required
            autoComplete="new-password"
            aria-label="Confirm the password"
            placeholder="Confirm the password"
          />
          <Button
            color="primary"
            type="submit"
            disabled={navigation.state !== "idle"}
          >
            Save and sign in
          </Button>
        </Flex>
      </Form>
    </PasswordPage>
  );
};
