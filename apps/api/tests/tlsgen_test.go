package tests

import (
	"bytes"
	"crypto/x509"
	"encoding/pem"
	"os"
	"testing"
	"time"

	. "baby-records/api/internal/tlsgen"
)

func loadTestCert(t *testing.T, path string) *x509.Certificate {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	block, _ := pem.Decode(data)
	if block == nil {
		t.Fatalf("decode %s: no PEM block", path)
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		t.Fatalf("parse %s: %v", path, err)
	}
	return cert
}

func hasDNSName(cert *x509.Certificate, name string) bool {
	for _, n := range cert.DNSNames {
		if n == name {
			return true
		}
	}
	return false
}

func hasIPAddress(cert *x509.Certificate, want string) bool {
	for _, ip := range cert.IPAddresses {
		if ip.String() == want {
			return true
		}
	}
	return false
}

func TestEnsureCreatesCAAndServerCert(t *testing.T) {
	dir := t.TempDir()
	p, err := Ensure(dir, []string{"baby.test", "10.20.30.40"})
	if err != nil {
		t.Fatalf("Ensure: %v", err)
	}

	ca := loadTestCert(t, p.CACert)
	server := loadTestCert(t, p.ServerCert)
	if !ca.IsCA {
		t.Fatal("CA certificate is not marked as CA")
	}
	if err := server.CheckSignatureFrom(ca); err != nil {
		t.Fatalf("server cert is not signed by CA: %v", err)
	}
	if !hasDNSName(server, "baby.test") || !hasDNSName(server, "localhost") {
		t.Fatalf("server DNS names missing expected entries: %v", server.DNSNames)
	}
	if !hasIPAddress(server, "10.20.30.40") || !hasIPAddress(server, "127.0.0.1") {
		t.Fatalf("server IP SANs missing expected entries: %v", server.IPAddresses)
	}
	validity := server.NotAfter.Sub(server.NotBefore)
	if validity < 396*24*time.Hour || validity > 399*24*time.Hour {
		t.Fatalf("unexpected server validity: %v", validity)
	}

	fi, err := os.Stat(p.ServerKey)
	if err != nil {
		t.Fatalf("stat server key: %v", err)
	}
	if perm := fi.Mode().Perm(); perm != 0o600 {
		t.Fatalf("server key permission = %o, want 600", perm)
	}
}

func TestEnsureKeepsCAAndReissuesForNewHost(t *testing.T) {
	dir := t.TempDir()
	p1, err := Ensure(dir, []string{"a.test"})
	if err != nil {
		t.Fatalf("first Ensure: %v", err)
	}
	ca1, err := os.ReadFile(p1.CACert)
	if err != nil {
		t.Fatalf("read CA: %v", err)
	}
	cert1, err := os.ReadFile(p1.ServerCert)
	if err != nil {
		t.Fatalf("read server cert: %v", err)
	}

	// 地址没变：CA 和服务器证书都应原样复用。
	p2, err := Ensure(dir, []string{"a.test"})
	if err != nil {
		t.Fatalf("second Ensure: %v", err)
	}
	ca2, _ := os.ReadFile(p2.CACert)
	cert2, _ := os.ReadFile(p2.ServerCert)
	if !bytes.Equal(ca1, ca2) {
		t.Fatal("CA changed when it should be reused")
	}
	if !bytes.Equal(cert1, cert2) {
		t.Fatal("server cert was reissued without a reason")
	}

	// 新增主机名：用同一 CA 重签服务器证书。
	p3, err := Ensure(dir, []string{"b.test"})
	if err != nil {
		t.Fatalf("third Ensure: %v", err)
	}
	ca3, _ := os.ReadFile(p3.CACert)
	cert3, _ := os.ReadFile(p3.ServerCert)
	if !bytes.Equal(ca1, ca3) {
		t.Fatal("CA changed when only the server cert should be reissued")
	}
	if bytes.Equal(cert1, cert3) {
		t.Fatal("server cert was not reissued for the new host")
	}
	if !hasDNSName(loadTestCert(t, p3.ServerCert), "b.test") {
		t.Fatal("reissued server cert does not cover the new host")
	}
}
