/** Broken in ways that come up in real life; the page finds and explains each one. */
export const EXAMPLE = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: "2"
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: nginx:1.29
          ports:
            - name: http
              contanerPort: 8080
          env:
            - name: DEBUG
              value: true
            - name: DB_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: web-secrets
                  key: password
          resources:
            limits:
              memory: 256m
---
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  selector:
    app: website  # doesn't match the pods above
  ports:
    - port: 80
      targetPort: http
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
spec:
  rules:
    - host: shop.example.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web
                port:
                  number: 8080
---
apiVersion: v1
kind: Secret
metadata:
  name: web-secrets
data:
  password: Y29ycmVjdC1ob3JzZQo=
`;
