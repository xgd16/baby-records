// Package tlsgen 为局域网 HTTPS 自动准备一套本地 CA 与服务器证书。
//
// 设计目标：
//   - 每台设备/每个部署首次启动时随机生成自己的 CA，互不相同；
//   - CA 私钥只落在本机数据目录，不随源码分发；
//   - 设备 IP 或主机名变化时，用同一 CA 重签服务器证书，手机无需重装根证书。
package tlsgen

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	caCertFile     = "ca.crt"
	caKeyFile      = "ca.key"
	serverCertFile = "server.crt"
	serverKeyFile  = "server.key"

	caValidYears     = 10
	serverValidDays  = 397 // Apple 对受信任服务器证书的有效期上限是 398 天
	serverRenewEarly = 30 * 24 * time.Hour
)

// Paths 指向目录下的一套证书文件。
type Paths struct {
	Dir        string
	CACert     string
	CAKey      string
	ServerCert string
	ServerKey  string
}

// Ensure 确保 dir 下存在可用的本地 CA 与服务器证书。
//
// 首次调用会生成随机 CA；服务器证书缺失、临近过期、与 CA 不匹配，
// 或没有覆盖当前设备地址时，会用同一 CA 重新签发。
// extraHosts 追加需要写进证书 SAN 的 IP 或域名。
func Ensure(dir string, extraHosts []string) (Paths, error) {
	p := Paths{
		Dir:        dir,
		CACert:     filepath.Join(dir, caCertFile),
		CAKey:      filepath.Join(dir, caKeyFile),
		ServerCert: filepath.Join(dir, serverCertFile),
		ServerKey:  filepath.Join(dir, serverKeyFile),
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return p, fmt.Errorf("create tls dir: %w", err)
	}
	// 目录里会有 CA 私钥，权限尽量收紧（已存在的目录也校正）。
	if err := os.Chmod(dir, 0o700); err != nil {
		return p, fmt.Errorf("chmod tls dir: %w", err)
	}

	ca, err := loadOrCreateCA(&p)
	if err != nil {
		return p, err
	}
	want := desiredHosts(extraHosts)
	if serverCertCovers(p.ServerCert, ca.cert, want) {
		return p, nil
	}
	if err := issueServerCert(&p, ca, want); err != nil {
		return p, err
	}
	return p, nil
}

type caBundle struct {
	cert *x509.Certificate
	key  *ecdsa.PrivateKey
}

// loadOrCreateCA 复用现有 CA；文件缺失、损坏或已过期时生成新的随机 CA。
func loadOrCreateCA(p *Paths) (*caBundle, error) {
	certPEM, certErr := os.ReadFile(p.CACert)
	keyPEM, keyErr := os.ReadFile(p.CAKey)
	if certErr == nil && keyErr == nil {
		ca, err := parseCA(certPEM, keyPEM)
		if err == nil && time.Until(ca.cert.NotAfter) > serverRenewEarly {
			return ca, nil
		}
		slog.Warn("existing local CA is unusable; generating a new one", "dir", p.Dir, "error", err)
	}
	return createCA(p)
}

func parseCA(certPEM, keyPEM []byte) (*caBundle, error) {
	cert, err := parseCertPEM(certPEM)
	if err != nil {
		return nil, err
	}
	if !cert.IsCA {
		return nil, errors.New("certificate is not a CA")
	}
	key, err := parseECKeyPEM(keyPEM)
	if err != nil {
		return nil, err
	}
	pub, ok := cert.PublicKey.(*ecdsa.PublicKey)
	if !ok || !pub.Equal(&key.PublicKey) {
		return nil, errors.New("CA certificate and private key do not match")
	}
	return &caBundle{cert: cert, key: key}, nil
}

func createCA(p *Paths) (*caBundle, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, fmt.Errorf("generate CA key: %w", err)
	}
	serial, err := randomSerial()
	if err != nil {
		return nil, err
	}
	now := time.Now()
	tmpl := &x509.Certificate{
		SerialNumber:          serial,
		Subject:               pkix.Name{CommonName: "Baby Records Local CA", Organization: []string{"Baby Records"}},
		NotBefore:             now.Add(-time.Hour),
		NotAfter:              now.AddDate(caValidYears, 0, 0),
		IsCA:                  true,
		BasicConstraintsValid: true,
		MaxPathLen:            0,
		MaxPathLenZero:        true,
		KeyUsage:              x509.KeyUsageCertSign | x509.KeyUsageCRLSign | x509.KeyUsageDigitalSignature,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		return nil, fmt.Errorf("create CA certificate: %w", err)
	}
	keyDER, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return nil, fmt.Errorf("marshal CA key: %w", err)
	}
	if err := writeFile(p.CACert, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o644); err != nil {
		return nil, err
	}
	if err := writeFile(p.CAKey, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER}), 0o600); err != nil {
		return nil, err
	}
	cert, err := x509.ParseCertificate(der)
	if err != nil {
		return nil, fmt.Errorf("parse generated CA: %w", err)
	}
	return &caBundle{cert: cert, key: key}, nil
}

// issueServerCert 用现有 CA 签发一张覆盖当前设备地址的服务器证书。
func issueServerCert(p *Paths, ca *caBundle, want hostSet) error {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return fmt.Errorf("generate server key: %w", err)
	}
	serial, err := randomSerial()
	if err != nil {
		return err
	}
	dns := want.sortedDNS()
	commonName := "Baby Records"
	if len(dns) > 0 {
		commonName = dns[0]
	}
	now := time.Now()
	tmpl := &x509.Certificate{
		SerialNumber:          serial,
		Subject:               pkix.Name{CommonName: commonName, Organization: []string{"Baby Records"}},
		NotBefore:             now.Add(-time.Hour),
		NotAfter:              now.AddDate(0, 0, serverValidDays),
		KeyUsage:              x509.KeyUsageDigitalSignature,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		DNSNames:              dns,
		IPAddresses:           want.sortedIPs(),
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, ca.cert, &key.PublicKey, ca.key)
	if err != nil {
		return fmt.Errorf("sign server certificate: %w", err)
	}
	keyDER, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return fmt.Errorf("marshal server key: %w", err)
	}
	if err := writeFile(p.ServerCert, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o644); err != nil {
		return err
	}
	return writeFile(p.ServerKey, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER}), 0o600)
}

// serverCertCovers 判断现有服务器证书是否仍可用：由当前 CA 签发、未临近过期，
// 且覆盖所有需要的 IP / 域名。
func serverCertCovers(path string, ca *x509.Certificate, want hostSet) bool {
	data, err := os.ReadFile(path)
	if err != nil {
		return false
	}
	cert, err := parseCertPEM(data)
	if err != nil {
		return false
	}
	if time.Until(cert.NotAfter) < serverRenewEarly {
		return false
	}
	if err := cert.CheckSignatureFrom(ca); err != nil {
		return false
	}
	have := map[string]bool{}
	for _, name := range cert.DNSNames {
		have["dns:"+strings.ToLower(name)] = true
	}
	for _, ip := range cert.IPAddresses {
		have["ip:"+canonicalIP(ip).String()] = true
	}
	for key := range want.dns {
		if !have["dns:"+key] {
			return false
		}
	}
	for key := range want.ips {
		if !have["ip:"+key] {
			return false
		}
	}
	return true
}

type hostSet struct {
	ips map[string]net.IP
	dns map[string]string // 小写 key -> 原始写法
}

// desiredHosts 收集服务器证书应覆盖的地址：回环、主机名、所有已启用的网卡地址，
// 以及调用方追加的域名/IP。
func desiredHosts(extra []string) hostSet {
	h := hostSet{ips: map[string]net.IP{}, dns: map[string]string{}}

	addIP := func(ip net.IP) {
		if ip == nil {
			return
		}
		ip = canonicalIP(ip)
		h.ips[ip.String()] = ip
	}
	addDNS := func(name string) {
		name = strings.TrimSpace(name)
		if name == "" {
			return
		}
		key := strings.ToLower(name)
		if _, ok := h.dns[key]; !ok {
			h.dns[key] = name
		}
	}

	addIP(net.ParseIP("127.0.0.1"))
	addIP(net.ParseIP("::1"))
	addDNS("localhost")

	if name, err := os.Hostname(); err == nil {
		name = strings.TrimSpace(name)
		addDNS(name)
		if name != "" && !strings.Contains(name, ".") {
			addDNS(name + ".local")
		}
	}

	for _, raw := range extra {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		if ip := net.ParseIP(raw); ip != nil {
			addIP(ip)
		} else {
			addDNS(raw)
		}
	}

	ifaces, err := net.Interfaces()
	if err == nil {
		for _, iface := range ifaces {
			if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
				continue
			}
			if skipInterface(iface.Name) {
				continue
			}
			addrs, err := iface.Addrs()
			if err != nil {
				continue
			}
			for _, addr := range addrs {
				var ip net.IP
				switch v := addr.(type) {
				case *net.IPNet:
					ip = v.IP
				case *net.IPAddr:
					ip = v.IP
				}
				if ip == nil || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() {
					continue
				}
				addIP(ip)
			}
		}
	}
	return h
}

// skipInterface 过滤容器/虚拟网桥，避免它们频繁增删导致服务器证书反复重签。
func skipInterface(name string) bool {
	for _, prefix := range []string{"docker", "veth", "br-", "virbr", "cni", "flannel"} {
		if strings.HasPrefix(name, prefix) {
			return true
		}
	}
	return false
}

func (h hostSet) sortedIPs() []net.IP {
	keys := make([]string, 0, len(h.ips))
	for k := range h.ips {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	ips := make([]net.IP, 0, len(keys))
	for _, k := range keys {
		ips = append(ips, h.ips[k])
	}
	return ips
}

func (h hostSet) sortedDNS() []string {
	keys := make([]string, 0, len(h.dns))
	for k := range h.dns {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	names := make([]string, 0, len(keys))
	for _, k := range keys {
		names = append(names, h.dns[k])
	}
	return names
}

func canonicalIP(ip net.IP) net.IP {
	if v4 := ip.To4(); v4 != nil {
		return v4
	}
	return ip
}

func randomSerial() (*big.Int, error) {
	limit := new(big.Int).Lsh(big.NewInt(1), 128)
	serial, err := rand.Int(rand.Reader, limit)
	if err != nil {
		return nil, fmt.Errorf("generate serial number: %w", err)
	}
	return serial.Add(serial, big.NewInt(1)), nil
}

func parseCertPEM(data []byte) (*x509.Certificate, error) {
	block, _ := pem.Decode(data)
	if block == nil || block.Type != "CERTIFICATE" {
		return nil, errors.New("no certificate PEM block")
	}
	return x509.ParseCertificate(block.Bytes)
}

func parseECKeyPEM(data []byte) (*ecdsa.PrivateKey, error) {
	block, _ := pem.Decode(data)
	if block == nil {
		return nil, errors.New("no private key PEM block")
	}
	return x509.ParseECPrivateKey(block.Bytes)
}

// writeFile 用临时文件 + rename 原子写入，避免进程中断留下半个证书。
func writeFile(path string, data []byte, mode os.FileMode) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".tmp-*")
	if err != nil {
		return fmt.Errorf("create temp file for %s: %w", path, err)
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)

	if err := tmp.Chmod(mode); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("chmod %s: %w", path, err)
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write %s: %w", path, err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("sync %s: %w", path, err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close %s: %w", path, err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("rename %s: %w", path, err)
	}
	return nil
}
