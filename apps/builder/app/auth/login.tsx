import { TooltipProvider } from "@radix-ui/react-tooltip";
import {
  Button,
  Flex,
  Text,
  theme,
  cssVar,
  webstudioBrand,
} from "@webstudio-is/design-system";
import { GithubIcon, GoogleIcon, WebstudioIcon } from "@webstudio-is/icons";
import { Form } from "@remix-run/react";
import { authPath } from "~/shared/router-utils";
import { PasswordLogin } from "./password-forms";
import { SecretLogin } from "./secret-login";

export type LoginProps = {
  errorMessage?: string;
  isGithubEnabled?: boolean;
  isGoogleEnabled?: boolean;
  isSecretLoginEnabled?: boolean;
  devPlanNames?: string[];
  isPasswordEnabled?: boolean;
  isSignupEnabled?: boolean;
  isPasswordResetEnabled?: boolean;
};

export const Login = ({
  errorMessage,
  isGithubEnabled,
  isGoogleEnabled,
  isSecretLoginEnabled,
  devPlanNames,
  isPasswordEnabled,
  isSignupEnabled,
  isPasswordResetEnabled,
}: LoginProps) => {
  return (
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
          Welcome to Webstudio
        </Text>

        <TooltipProvider>
          <Flex direction="column" gap="3" css={{ width: "100%" }}>
            {isPasswordEnabled && (
              <PasswordLogin
                isSignupEnabled={isSignupEnabled}
                isPasswordResetEnabled={isPasswordResetEnabled}
              />
            )}
            <Form method="post" style={{ display: "contents" }}>
              <Button
                disabled={isGoogleEnabled === false}
                prefix={<GoogleIcon size={22} />}
                color="primary"
                css={{ height: theme.spacing[15] }}
                formAction={authPath({ provider: "google" })}
              >
                Sign in with Google
              </Button>
              <Button
                disabled={isGithubEnabled === false}
                prefix={<GithubIcon size={22} fill="currentColor" />}
                color="ghost"
                css={{
                  border: `1px solid ${cssVar("--border-default")}`,
                  height: theme.spacing[15],
                }}
                formAction={authPath({ provider: "github" })}
              >
                Sign in with GitHub
              </Button>
            </Form>
            {isSecretLoginEnabled && (
              <SecretLogin
                devPlanNames={devPlanNames}
                isOwnerOnly={isPasswordEnabled}
              />
            )}
          </Flex>
        </TooltipProvider>
        {errorMessage ? (
          <Text align="center" color="destructive">
            {errorMessage}
          </Text>
        ) : null}
      </Flex>
    </Flex>
  );
};
