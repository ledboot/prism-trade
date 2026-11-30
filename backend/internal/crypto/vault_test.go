package crypto

import "testing"

func TestVaultEncryptDecrypt(t *testing.T) {
	vault := NewVault("test-master-secret-2026")
	original := "bn_live_9823479283749823749823aBcD"

	enc, err := vault.Encrypt(original)
	if err != nil {
		t.Fatalf("encrypt failed: %v", err)
	}
	if enc == original || enc == "" {
		t.Fatalf("unexpected ciphertext: %s", enc)
	}

	dec, err := vault.Decrypt(enc)
	if err != nil {
		t.Fatalf("decrypt failed: %v", err)
	}
	if dec != original {
		t.Fatalf("expected %s, got %s", original, dec)
	}

	masked := MaskSecret(original)
	if masked != "bn_l****aBcD" {
		t.Fatalf("unexpected mask: %s", masked)
	}
}
