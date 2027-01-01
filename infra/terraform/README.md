# Terraform copy of the AWS setup

The live system is deployed by CloudFormation (`infra/template.yaml`, `pnpm run deploy`). This folder describes the same setup in Terraform. It is **not in use yet**, and it has never been applied.

**Do not run `terraform apply` with the default name in the live account.** The resources already exist, and two tools must not manage the same ones.

## Check it against the live system

Read only. It changes nothing.

```bash
pnpm build
AWS_PROFILE=... node infra/terraform/compare.mjs            # add --values to see each difference
```

## Start a new copy (another AWS account, or another name)

1. Verify the sender in SES, and get a certificate in us-east-1 if you want your own domain.
2. Make a secret of at least 32 characters and keep it safe. Changing it later breaks every issued ticket.
3. Keep the state somewhere private and encrypted, such as an S3 bucket. It contains the secret. Never commit it.
4. Build and apply:

```bash
pnpm build
cd infra/terraform
export TF_VAR_signing_secret=...
terraform init
terraform apply -var name=ssnhacks-copy -var email_from=noreply@example.com -var email_identity=example.com
```

5. Build the dashboard with the outputs (`VITE_API_URL`, `VITE_COGNITO_CLIENT_ID`, `VITE_COGNITO_REGION`, `VITE_DEV_LOGIN=0`) and copy `web/dist` to the web bucket. The last lines of `infra/deploy.mjs` show how.

## Move the live system to Terraform

Do this after the event, never during it.

1. Back up the table and the files bucket.
2. Run `compare.mjs`. Nothing may say delete or replace.
3. Keep every resource when removing the CloudFormation stack: set `DeletionPolicy: Retain` on all of them, deploy that, then delete the stack.
4. Import each resource (the ids are listed in `compare.mjs`), then apply.
5. Change `infra/deploy.mjs` to use Terraform, and run `pnpm load:live`.

Terraform does not make the system run on another cloud. These are all AWS services.
