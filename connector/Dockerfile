# Image Connector. Ngữ cảnh dựng là gốc repo, chỉ cần các tệp trong lệnh COPY: xem connector/dung-image.sh
FROM node:24-bookworm-slim
RUN groupadd -g 10001 nc && useradd -u 10001 -g nc -M -s /usr/sbin/nologin nc && install -d -o nc -g nc -m 0700 /data
WORKDIR /app
COPY api/lib/connector/giao-thuc.mjs api/lib/connector/khach.mjs api/lib/connector/
COPY connector/chay.mjs connector/
COPY connector/lib/ connector/lib/
COPY connector/may-khach/bo-noi.mjs connector/may-khach/goi.mjs connector/may-khach/chung.mjs connector/may-khach/
COPY connector/khoa-cap-nhat.pub connector/
ENV NC_KHOA_CONG=/app/connector/khoa-cap-nhat.pub
USER 10001:10001
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "/app/connector/chay.mjs", "kiem"]
ENTRYPOINT ["node", "--disable-warning=ExperimentalWarning", "/app/connector/chay.mjs"]
CMD ["chay"]
