# Windows PowerShell 5.1 cannot export a PKCS#8 key directly.
# This writes the public certificate and the RSA pieces. Node turns those into a PEM.
param(
  [Parameter(Mandatory = $true)][string]$CertPath,
  [Parameter(Mandatory = $true)][string]$KeyPath,
  [Parameter(Mandatory = $true)][string]$SanExtension
)

$ErrorActionPreference = 'Stop'

$cert = New-SelfSignedCertificate `
  -Subject 'CN=handyman-tracker-dev' `
  -KeyAlgorithm RSA `
  -KeyLength 2048 `
  -KeyExportPolicy Exportable `
  -NotAfter (Get-Date).AddDays(30) `
  -TextExtension @($SanExtension) `
  -CertStoreLocation 'Cert:\CurrentUser\My'

try {
  $rsa = [System.Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($cert)
  $params = $rsa.ExportParameters($true)
  $parts = [ordered]@{
    n = [Convert]::ToBase64String($params.Modulus)
    e = [Convert]::ToBase64String($params.Exponent)
    d = [Convert]::ToBase64String($params.D)
    p = [Convert]::ToBase64String($params.P)
    q = [Convert]::ToBase64String($params.Q)
    dp = [Convert]::ToBase64String($params.DP)
    dq = [Convert]::ToBase64String($params.DQ)
    qi = [Convert]::ToBase64String($params.InverseQ)
  }
  $certBytes = $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert)
  $opts = [System.Base64FormattingOptions]::InsertLineBreaks
  $certPem = "-----BEGIN CERTIFICATE-----`r`n" + [Convert]::ToBase64String($certBytes, $opts) + "`r`n-----END CERTIFICATE-----`r`n"
  [System.IO.File]::WriteAllText($CertPath, $certPem)
  [System.IO.File]::WriteAllText($KeyPath, ($parts | ConvertTo-Json -Compress))
} finally {
  Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($cert.Thumbprint)" -Force -ErrorAction SilentlyContinue
}
