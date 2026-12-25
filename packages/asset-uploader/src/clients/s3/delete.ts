import type { SignatureV4 } from "@smithy/signature-v4";
import { createS3ObjectUrl } from "./object-url";
import { createS3FetchHeaders, signS3Request } from "./request-headers";

export const deleteFromS3 = async ({
  signer,
  name,
  endpoint,
  bucket,
}: {
  signer: SignatureV4;
  name: string;
  endpoint: string;
  bucket: string;
}) => {
  const url = createS3ObjectUrl({ endpoint, bucket, key: name });
  const request = await signS3Request({
    signer,
    url,
    method: "DELETE",
    headers: { "x-amz-content-sha256": "UNSIGNED-PAYLOAD" },
  });
  const response = await fetch(url, {
    method: request.method,
    headers: createS3FetchHeaders(request.headers),
  });
  if (response.ok === false && response.status !== 404) {
    throw new Error(`Cannot delete file ${name}: status ${response.status}`);
  }
};
