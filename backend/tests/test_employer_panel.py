"""
Backend tests for Employer Panel endpoints
Tests: Employee CRUD, Expense Approval, Early Salary Approval, Voucher Creation, Reports
"""
import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://hr-dashboard-156.preview.emergentagent.com')

EMPLOYER_EMAIL = os.environ.get("TEST_EMPLOYER_LOGIN_ID")
EMPLOYER_PASSWORD = os.environ.get("TEST_EMPLOYER_PASSWORD")
TEST_EMPLOYEE_ID = os.environ.get("TEST_EMPLOYEE_ID", "test_employee_id")


def require_employer_credentials():
    if not EMPLOYER_EMAIL or not EMPLOYER_PASSWORD:
        pytest.skip("Set TEST_EMPLOYER_LOGIN_ID and TEST_EMPLOYER_PASSWORD to run seeded employer login tests")


class TestEmployerLogin:
    """Test employer authentication"""
    
    def test_employer_login_success(self):
        """POST /api/login with employer credentials returns role=employer"""
        require_employer_credentials()
        response = requests.post(f"{BASE_URL}/api/login", json={
            "email": EMPLOYER_EMAIL,
            "password": EMPLOYER_PASSWORD
        })
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert "user" in data
        assert data["user"]["role"] == "employer"
        assert data["user"]["email"] == EMPLOYER_EMAIL
        print(f"✓ Employer login successful, role={data['user']['role']}")


class TestEmployerEmployees:
    """Test employee CRUD operations by employer"""
    
    created_employee_id = None
    
    def test_get_employees_list(self):
        """GET /api/employer/employees returns employee list"""
        response = requests.get(f"{BASE_URL}/api/employer/employees")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert "employees" in data
        assert isinstance(data["employees"], list)
        print(f"✓ Got {len(data['employees'])} employees")
    
    def test_add_employee_with_full_profile(self):
        """POST /api/employer/employees adds new employee with full profile"""
        unique_id = str(uuid.uuid4())[:8]
        employee_data = {
            "name": f"Test Employee {unique_id}",
            "email": f"test_emp_{unique_id}@company.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "monthly_salary": 75000,
            "designation": "Software Engineer",
            "department": "Engineering",
            "bank_account": "1234567890123456",
            "bank_name": "HDFC Bank",
            "ifsc_code": "HDFC0001234",
            "address": "123 Test Street, City"
        }
        
        response = requests.post(
            f"{BASE_URL}/api/employer/employees?employer_id=test_employer",
            json=employee_data
        )
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert "employee" in data
        emp = data["employee"]
        assert emp["name"] == employee_data["name"]
        assert emp["email"] == employee_data["email"]
        assert emp["monthly_salary"] == employee_data["monthly_salary"]
        assert emp["designation"] == employee_data["designation"]
        assert emp["department"] == employee_data["department"]
        assert emp["bank_account"] == employee_data["bank_account"]
        
        # Store for deletion test
        TestEmployerEmployees.created_employee_id = emp["id"]
        print(f"✓ Employee added: {emp['name']} (id={emp['id']})")
        return emp["id"]
    
    def test_delete_employee(self):
        """DELETE /api/employer/employees/{user_id} deletes employee"""
        # First create an employee to delete
        if not TestEmployerEmployees.created_employee_id:
            emp_id = self.test_add_employee_with_full_profile()
        else:
            emp_id = TestEmployerEmployees.created_employee_id
        
        response = requests.delete(f"{BASE_URL}/api/employer/employees/{emp_id}")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        print(f"✓ Employee deleted: {emp_id}")
        
        # Verify deletion
        get_response = requests.get(f"{BASE_URL}/api/employer/employees/{emp_id}")
        assert get_response.status_code == 404
        print("✓ Verified employee no longer exists")


class TestEmployerExpenses:
    """Test expense management by employer"""
    
    created_expense_id = None
    
    def test_get_expenses(self):
        """GET /api/employer/expenses returns expenses with employee_name"""
        response = requests.get(f"{BASE_URL}/api/employer/expenses")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert "expenses" in data
        assert isinstance(data["expenses"], list)
        
        # Check structure of expenses
        if len(data["expenses"]) > 0:
            exp = data["expenses"][0]
            assert "employee_name" in exp
            print(f"✓ Got {len(data['expenses'])} expenses, first expense has employee_name: {exp['employee_name']}")
        else:
            print("✓ No expenses found (empty list)")
    
    def test_create_expense_for_approval(self):
        """Create a pending expense for approval testing"""
        expense_data = {
            "employee_id": TEST_EMPLOYEE_ID,
            "category": "travel",
            "amount": 1500,
            "description": "Test expense for approval"
        }
        
        response = requests.post(f"{BASE_URL}/api/expenses/submit", json=expense_data)
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        TestEmployerExpenses.created_expense_id = data["expense"]["id"]
        print(f"✓ Created test expense: {data['expense']['id']}")
        return data["expense"]["id"]
    
    def test_approve_expense(self):
        """PUT /api/employer/expenses/{expense_id}/approve?action=approved"""
        # Create an expense first
        if not TestEmployerExpenses.created_expense_id:
            expense_id = self.test_create_expense_for_approval()
        else:
            expense_id = TestEmployerExpenses.created_expense_id
        
        response = requests.put(f"{BASE_URL}/api/employer/expenses/{expense_id}/approve?action=approved")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        print(f"✓ Expense approved: {expense_id}")
    
    def test_reject_expense(self):
        """PUT /api/employer/expenses/{expense_id}/approve?action=rejected"""
        # Create a new expense
        expense_data = {
            "employee_id": TEST_EMPLOYEE_ID,
            "category": "misc",
            "amount": 500,
            "description": "Test expense for rejection"
        }
        
        response = requests.post(f"{BASE_URL}/api/expenses/submit", json=expense_data)
        assert response.status_code == 200
        expense_id = response.json()["expense"]["id"]
        
        # Reject it
        response = requests.put(f"{BASE_URL}/api/employer/expenses/{expense_id}/approve?action=rejected")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        print(f"✓ Expense rejected: {expense_id}")


class TestEmployerEarlySalary:
    """Test early salary request management by employer"""
    
    def test_get_salary_requests(self):
        """GET /api/employer/early-salary returns requests with employee_name"""
        response = requests.get(f"{BASE_URL}/api/employer/early-salary")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert "requests" in data
        assert isinstance(data["requests"], list)
        
        if len(data["requests"]) > 0:
            req = data["requests"][0]
            assert "employee_name" in req
            print(f"✓ Got {len(data['requests'])} salary requests, first has employee_name: {req['employee_name']}")
        else:
            print("✓ No salary requests found (empty list)")
    
    def test_approve_salary_request(self):
        """PUT /api/employer/early-salary/{request_id}/approve?action=approved"""
        # First get a pending request or skip
        response = requests.get(f"{BASE_URL}/api/employer/early-salary")
        data = response.json()
        
        pending_requests = [r for r in data["requests"] if r["status"] == "pending"]
        
        if len(pending_requests) == 0:
            print("⚠ No pending salary requests to approve (skipping)")
            pytest.skip("No pending salary requests available for testing")
        
        request_id = pending_requests[0]["id"]
        response = requests.put(f"{BASE_URL}/api/employer/early-salary/{request_id}/approve?action=approved")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        print(f"✓ Salary request approved: {request_id}")
    
    def test_disburse_salary_request(self):
        """PUT /api/employer/early-salary/{request_id}/approve?action=disbursed"""
        # First get an approved request
        response = requests.get(f"{BASE_URL}/api/employer/early-salary")
        data = response.json()
        
        approved_requests = [r for r in data["requests"] if r["status"] == "approved"]
        
        if len(approved_requests) == 0:
            print("⚠ No approved salary requests to disburse (skipping)")
            pytest.skip("No approved salary requests available for testing")
        
        request_id = approved_requests[0]["id"]
        response = requests.put(f"{BASE_URL}/api/employer/early-salary/{request_id}/approve?action=disbursed")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        print(f"✓ Salary request disbursed: {request_id}")


class TestEmployerVouchers:
    """Test UPI voucher management by employer"""
    
    created_voucher_id = None
    
    def test_create_voucher(self):
        """POST /api/employer/vouchers/create creates UPI voucher"""
        voucher_data = {
            "employee_id": TEST_EMPLOYEE_ID,
            "name": "Test Food Voucher",
            "category": "food",
            "total": 5000,
            "expiry": "2026-12-31",
            "upi_id": "test@upi"
        }
        
        response = requests.post(f"{BASE_URL}/api/employer/vouchers/create", json=voucher_data)
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert "voucher" in data
        
        voucher = data["voucher"]
        assert voucher["name"] == voucher_data["name"]
        assert voucher["category"] == voucher_data["category"]
        assert voucher["total"] == voucher_data["total"]
        assert voucher["balance"] == voucher_data["total"]  # Initial balance = total
        assert voucher["employee_id"] == TEST_EMPLOYEE_ID
        
        TestEmployerVouchers.created_voucher_id = voucher["id"]
        print(f"✓ Voucher created: {voucher['name']} (id={voucher['id']}, amount=₹{voucher['total']})")
    
    def test_get_all_vouchers(self):
        """GET /api/employer/vouchers returns all vouchers"""
        response = requests.get(f"{BASE_URL}/api/employer/vouchers")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert "vouchers" in data
        assert isinstance(data["vouchers"], list)
        
        print(f"✓ Got {len(data['vouchers'])} vouchers")
        
        # Verify our created voucher is in the list
        if TestEmployerVouchers.created_voucher_id:
            found = any(v["id"] == TestEmployerVouchers.created_voucher_id for v in data["vouchers"])
            assert found, "Created voucher not found in list"
            print("✓ Created voucher found in list")


class TestEmployerReports:
    """Test employer reports"""
    
    def test_early_salary_report(self):
        """GET /api/employer/reports/early-salary returns report with summary"""
        response = requests.get(f"{BASE_URL}/api/employer/reports/early-salary")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert "requests" in data
        assert "summary" in data
        
        summary = data["summary"]
        assert "total_requests" in summary
        assert "total_disbursed" in summary
        assert "total_fee" in summary
        assert "pending" in summary
        assert "approved" in summary
        
        print(f"✓ Early Salary Report - Total: {summary['total_requests']}, Disbursed: ₹{summary['total_disbursed']}, Fees: ₹{summary['total_fee']}")
    
    def test_voucher_report(self):
        """GET /api/employer/reports/vouchers returns report with summary"""
        response = requests.get(f"{BASE_URL}/api/employer/reports/vouchers")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert "vouchers" in data
        assert "summary" in data
        
        summary = data["summary"]
        assert "total_vouchers" in summary
        assert "total_issued" in summary
        assert "total_balance" in summary
        assert "total_used" in summary
        assert "active" in summary
        
        print(f"✓ Voucher Report - Total: {summary['total_vouchers']}, Issued: ₹{summary['total_issued']}, Balance: ₹{summary['total_balance']}, Used: ₹{summary['total_used']}")


class TestEdgeCases:
    """Test edge cases and error handling"""
    
    def test_invalid_expense_action(self):
        """PUT /api/employer/expenses/{id}/approve?action=invalid returns 400"""
        response = requests.put(f"{BASE_URL}/api/employer/expenses/fake_id/approve?action=invalid_action")
        assert response.status_code == 400
        print("✓ Invalid expense action returns 400")
    
    def test_invalid_salary_action(self):
        """PUT /api/employer/early-salary/{id}/approve?action=invalid returns 400"""
        response = requests.put(f"{BASE_URL}/api/employer/early-salary/fake_id/approve?action=invalid_action")
        assert response.status_code == 400
        print("✓ Invalid salary action returns 400")
    
    def test_delete_nonexistent_employee(self):
        """DELETE /api/employer/employees/{fake_id} returns 404"""
        response = requests.delete(f"{BASE_URL}/api/employer/employees/nonexistent_id_12345")
        assert response.status_code == 404
        print("✓ Delete nonexistent employee returns 404")
    
    def test_create_voucher_invalid_employee(self):
        """POST /api/employer/vouchers/create with invalid employee returns 404"""
        voucher_data = {
            "employee_id": "nonexistent_emp_xyz",
            "name": "Test Voucher",
            "category": "food",
            "total": 1000
        }
        response = requests.post(f"{BASE_URL}/api/employer/vouchers/create", json=voucher_data)
        assert response.status_code == 404
        print("✓ Create voucher with invalid employee returns 404")
    
    def test_create_voucher_zero_amount(self):
        """POST /api/employer/vouchers/create with zero amount returns 400"""
        voucher_data = {
            "employee_id": TEST_EMPLOYEE_ID,
            "name": "Zero Voucher",
            "category": "food",
            "total": 0
        }
        response = requests.post(f"{BASE_URL}/api/employer/vouchers/create", json=voucher_data)
        assert response.status_code == 400
        print("✓ Create voucher with zero amount returns 400")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
