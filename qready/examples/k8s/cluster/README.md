# Albion cluster (fictional)

A ConfigMap trust bundle and a kubeconfig for a fictional Kubernetes cluster. Both carry the same P-384 cluster CA certificate, valid to 2036-01-01: inline PEM in the ConfigMap, base64-encoded PEM in the kubeconfig's `certificate-authority-data`. Public certificate only; the CA's private key was never written, and the kubeconfig signs in through an exec plugin, so it holds no client key.
