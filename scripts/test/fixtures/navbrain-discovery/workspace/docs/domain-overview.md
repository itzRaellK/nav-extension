# Domain overview

The sample application contains authentication, login, checkout and receipt
features. Authentication returns an explicit result rather than throwing for
expected credential outcomes. The UI is responsible for choosing the next
screen after authentication.

Order totals are represented in integer cents. Receipt formatting is isolated
from total calculation so other delivery channels can reuse the same totals.
Checkout can select regional shipping through a rollout-controlled feature
flag.

This overview is useful orientation, but implementation questions should be
confirmed against the current source files.
